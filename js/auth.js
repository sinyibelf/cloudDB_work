// ===== 관리자 로그인 (Cognito) + 관리자용 AppSync 호출 =====
// Amplify 없이 fetch로 Cognito InitiateAuth(USER_PASSWORD_AUTH)를 호출해 토큰을 받는다.
// 받은 ID 토큰을 Authorization 헤더에 넣으면 AppSync가 Cognito 사용자로 인식한다.
// 필요한 파일: js/config.js, js/api.js(ApiError 사용)보다 뒤에 불러올 것

// --- Cognito 설정 (비밀값 아님: 사용자 풀 ID / 앱 클라이언트 ID는 브라우저에 공개돼도 됨) ---
const COGNITO_CONFIG = {
  REGION: "ap-northeast-2",
  USER_POOL_ID: "ap-northeast-2_aB3WhMLt2",
  CLIENT_ID: "ge5n96o9vk0arfj55tabh0frq",
};

// 로그인 정보는 sessionStorage에 저장 (브라우저 탭을 닫으면 자동으로 지워짐)
const ADMIN_SESSION_KEY = "adminSession";

function loadSession() {
  try {
    return JSON.parse(sessionStorage.getItem(ADMIN_SESSION_KEY));
  } catch (e) {
    return null;
  }
}

function saveSession(result, username, oldRefreshToken) {
  const session = {
    username,
    idToken: result.IdToken,
    // 토큰 갱신 응답에는 RefreshToken이 없으므로 기존 값을 유지
    refreshToken: result.RefreshToken || oldRefreshToken,
    expiresAt: Date.now() + result.ExpiresIn * 1000,
  };
  sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
  return session;
}

function clearSession() {
  sessionStorage.removeItem(ADMIN_SESSION_KEY);
}

// --- Cognito API 호출 공통 함수 ---
// target: "InitiateAuth" 등, body: 요청 본문 -> 응답 JSON
async function cognitoCall(target, body) {
  let res, json;
  try {
    res = await fetch(`https://cognito-idp.${COGNITO_CONFIG.REGION}.amazonaws.com/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-amz-json-1.1",
        "X-Amz-Target": `AWSCognitoIdentityProviderService.${target}`,
      },
      body: JSON.stringify(body),
    });
    json = await res.json();
  } catch (e) {
    throw new ApiError("NetworkError", "로그인 서버에 연결하지 못했습니다");
  }
  if (!res.ok) {
    // 예: "NotAuthorizedException" (아이디/비밀번호 오류)
    const type = (json.__type || "AuthError").split("#").pop();
    throw new ApiError(type, json.message);
  }
  return json;
}

// --- 로그인 / 로그아웃 ---
async function adminLogin(username, password) {
  const r = await cognitoCall("InitiateAuth", {
    AuthFlow: "USER_PASSWORD_AUTH",
    ClientId: COGNITO_CONFIG.CLIENT_ID,
    AuthParameters: { USERNAME: username, PASSWORD: password },
  });
  // 임시 비밀번호 상태 등 추가 절차가 필요한 계정은 이 화면에서 처리하지 않음
  if (r.ChallengeName) {
    throw new ApiError("ChallengeRequired", `추가 인증 필요: ${r.ChallengeName}`);
  }
  return saveSession(r.AuthenticationResult, username);
}

function adminLogout() {
  clearSession();
  location.href = "login.html";
}

// --- 유효한 ID 토큰 얻기 (만료 1분 전이면 refresh token으로 갱신) ---
async function getIdToken() {
  const s = loadSession();
  if (!s) return null;
  if (Date.now() < s.expiresAt - 60 * 1000) return s.idToken;
  if (!s.refreshToken) {
    clearSession();
    return null;
  }
  try {
    const r = await cognitoCall("InitiateAuth", {
      AuthFlow: "REFRESH_TOKEN_AUTH",
      ClientId: COGNITO_CONFIG.CLIENT_ID,
      AuthParameters: { REFRESH_TOKEN: s.refreshToken },
    });
    return saveSession(r.AuthenticationResult, s.username, s.refreshToken).idToken;
  } catch (e) {
    clearSession();
    return null;
  }
}

// 로그인 페이지로 보내기 (로그인 후 원래 페이지로 돌아오도록 next 전달)
function goLogin() {
  const here = location.pathname.split("/").pop() + location.search;
  location.href = "login.html?next=" + encodeURIComponent(here);
}

// 관리자 페이지 진입 시 호출: 로그인 안 했으면 로그인 페이지로 이동하고 false 반환
async function requireAdmin() {
  const token = await getIdToken();
  if (!token) {
    goLogin();
    return false;
  }
  return true;
}

// --- 관리자용 GraphQL 호출 (x-api-key 대신 Authorization: ID 토큰) ---
async function adminGql(query, variables = {}) {
  const token = await getIdToken();
  if (!token) {
    goLogin();
    throw new ApiError("Unauthorized", "로그인이 필요합니다");
  }

  let json;
  try {
    const res = await fetch(APPSYNC_CONFIG.ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: token },
      body: JSON.stringify({ query, variables }),
    });
    json = await res.json();
  } catch (e) {
    throw new ApiError("NetworkError", "서버에 연결하지 못했습니다");
  }

  if (json.errors && json.errors.length > 0) {
    const first = json.errors[0];
    // 토큰이 거부되면(만료/무효) 다시 로그인
    if (first.errorType === "UnauthorizedException") {
      clearSession();
      goLogin();
    }
    throw new ApiError(first.errorType || "UnknownError", first.message);
  }
  return json.data;
}

// --- 관리자 화면에서 쓰는 API (스키마: docs/schema.graphql) ---
// 관리자 화면의 조회도 Cognito 토큰으로 호출 (API 키가 없어도 관리자 화면은 동작)
const adminApi = {
  // 조회: 페르소나 전체
  async listPersonas() {
    const d = await adminGql(`query { listPersonas { ${PERSONA_FIELDS} } }`);
    return (d.listPersonas || []).filter(Boolean).map(normalizePersona);
  },
  // 조회: 페르소나별 경험 기록 전체 (nextToken이 null이 될 때까지)
  async listAllExperiencesByPersona(personaId) {
    const all = [];
    let nextToken = null;
    let guard = 0;
    do {
      const d = await adminGql(
        `query ($personaId: ID!, $limit: Int, $nextToken: String) {
           listExperiencesByPersona(personaId: $personaId, limit: $limit, nextToken: $nextToken) {
             items { ${EXPERIENCE_FIELDS} }
             nextToken
           }
         }`,
        { personaId, limit: 10, nextToken }
      );
      const page = d.listExperiencesByPersona || {};
      all.push(...(page.items || []).filter(Boolean).map(normalizeExperience));
      nextToken = page.nextToken || null;
    } while (nextToken && ++guard < 100);
    return all;
  },

  // 기능 4: 페르소나
  async createPersona(input) {
    const d = await adminGql(
      `mutation ($input: PersonaInput!) { createPersona(input: $input) { ${PERSONA_FIELDS} } }`,
      { input }
    );
    return d.createPersona;
  },
  async updatePersona(personaId, input) {
    const d = await adminGql(
      `mutation ($personaId: ID!, $input: PersonaInput!) { updatePersona(personaId: $personaId, input: $input) { ${PERSONA_FIELDS} } }`,
      { personaId, input }
    );
    return d.updatePersona;
  },
  async deletePersona(personaId) {
    const d = await adminGql(
      `mutation ($personaId: ID!) { deletePersona(personaId: $personaId) { personaId } }`,
      { personaId }
    );
    return d.deletePersona;
  },

  // 기능 4: 경험 기록
  async createExperience(input) {
    const d = await adminGql(
      `mutation ($input: CreateExperienceInput!) { createExperience(input: $input) { ${EXPERIENCE_FIELDS} } }`,
      { input }
    );
    return d.createExperience;
  },
  async updateExperience(experienceId, input) {
    const d = await adminGql(
      `mutation ($experienceId: ID!, $input: UpdateExperienceInput!) { updateExperience(experienceId: $experienceId, input: $input) { ${EXPERIENCE_FIELDS} } }`,
      { experienceId, input }
    );
    return d.updateExperience;
  },
  async deleteExperience(experienceId) {
    const d = await adminGql(
      `mutation ($experienceId: ID!) { deleteExperience(experienceId: $experienceId) { experienceId } }`,
      { experienceId }
    );
    return d.deleteExperience;
  },

  // 기능 5: 질문 관리
  async listQuestionsByStatus(status, limit, nextToken) {
    const d = await adminGql(
      `query ($status: QuestionStatus!, $limit: Int, $nextToken: String) {
         listQuestionsByStatus(status: $status, limit: $limit, nextToken: $nextToken) {
           items { ${QUESTION_FIELDS} }
           nextToken
         }
       }`,
      { status, limit, nextToken }
    );
    const page = d.listQuestionsByStatus || {};
    return { items: (page.items || []).filter(Boolean), nextToken: page.nextToken || null };
  },
  // 답변대기 개수 (S07 상단 표시용): 페이지를 끝까지 넘기며 센다
  async countPendingQuestions() {
    let count = 0;
    let nextToken = null;
    let guard = 0;
    do {
      const page = await adminApi.listQuestionsByStatus("PENDING", 50, nextToken);
      count += page.items.length;
      nextToken = page.nextToken;
    } while (nextToken && ++guard < 50);
    return count;
  },
  async answerQuestion(questionId, answer) {
    const d = await adminGql(
      `mutation ($questionId: ID!, $answer: String!) { answerQuestion(questionId: $questionId, answer: $answer) { ${QUESTION_FIELDS} } }`,
      { questionId, answer }
    );
    return d.answerQuestion;
  },
  async hideQuestion(questionId) {
    const d = await adminGql(
      `mutation ($questionId: ID!) { hideQuestion(questionId: $questionId) { ${QUESTION_FIELDS} } }`,
      { questionId }
    );
    return d.hideQuestion;
  },
  async deleteQuestion(questionId) {
    const d = await adminGql(
      `mutation ($questionId: ID!) { deleteQuestion(questionId: $questionId) { questionId } }`,
      { questionId }
    );
    return d.deleteQuestion;
  },
};
