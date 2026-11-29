// ===== 관리자 화면 (로그인 / S07 기록 관리 / S08 질문 관리) =====
// 필요한 파일 순서: config.js -> api.js -> data.js -> app.js -> auth.js -> admin.js
// app.js의 공통 도우미(esc, formatDate, tagsHtml, byLatest, showToast 등)를 그대로 사용한다.

// --- 관리자 화면 오류 문구 ---
const ADMIN_ERROR_MESSAGES = {
  NotAuthorizedException: "아이디 또는 비밀번호가 올바르지 않습니다",
  UserNotFoundException: "아이디 또는 비밀번호가 올바르지 않습니다",
  ChallengeRequired: "비밀번호 변경 등 추가 절차가 필요한 계정입니다",
  PersonaHasExperiences: "경험 기록이 남아 있는 페르소나는 삭제할 수 없습니다",
  NotFound: "이미 삭제되었거나 존재하지 않는 항목입니다",
  Unauthorized: "로그인이 필요합니다",
  NetworkError: "서버에 연결하지 못했습니다. 잠시 후 다시 시도해주세요",
};

function adminErrorMessage(err) {
  if (err && err.errorType === "ValidationError") return `입력 내용을 확인해주세요 (${err.message})`;
  return ADMIN_ERROR_MESSAGES[err && err.errorType] || DEFAULT_ERROR_MESSAGE;
}

// "a, b, c" -> ["a", "b", "c"] (빈 값 제거, 중복 제거)
function parseTags(text) {
  return [...new Set(text.split(",").map((t) => t.trim()).filter((t) => t !== ""))];
}

// 관리자 상단 바: 로그인한 사용자, 메뉴, 로그아웃
function renderAdminBar(active) {
  const s = loadSession();
  const links = [
    ["admin.html", "기록 관리"],
    ["admin-questions.html", "질문 관리"],
  ];
  document.getElementById("admin-bar").innerHTML = `
    <div class="admin-bar block">
      <span class="meta">관리자: <b>${esc(s ? s.username : "")}</b></span>
      <nav>
        ${links
          .map(([href, label]) => `<a class="btn" href="${href}" ${href === active ? 'aria-pressed="true"' : ""}>${label}</a>`)
          .join(" ")}
        <button type="button" class="btn" id="logout-btn">로그아웃</button>
      </nav>
    </div>`;
  document.getElementById("logout-btn").onclick = adminLogout;
}

// =====================================================================
// 로그인 화면
// =====================================================================
async function renderLogin() {
  const next = getParam("next") || "admin.html";
  // 이미 로그인되어 있으면 바로 이동
  if (await getIdToken()) {
    location.href = next;
    return;
  }

  const form = document.getElementById("login-form");
  const msg = document.getElementById("login-message");
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const username = document.getElementById("login-username").value.trim();
    const password = document.getElementById("login-password").value;
    if (!username || !password) return (msg.textContent = "아이디와 비밀번호를 입력해주세요");

    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    msg.textContent = "로그인 중...";
    try {
      await adminLogin(username, password);
      location.href = next;
    } catch (err) {
      console.error(err);
      msg.textContent = adminErrorMessage(err);
      btn.disabled = false;
    }
  };
}

// =====================================================================
// S07 기록 관리: 페르소나 / 경험 기록 작성, 수정, 삭제 + 답변 대기 개수
// =====================================================================
async function renderAdminRecords() {
  if (!(await requireAdmin())) return;
  renderAdminBar("admin.html");

  const pendingBox = document.getElementById("pending-count");
  const personaBox = document.getElementById("admin-persona-list");
  const expBox = document.getElementById("admin-experience-list");
  const filterSelect = document.getElementById("exp-filter");
  const sortSelect = document.getElementById("exp-sort");

  let personas = [];
  let experiences = [];

  // --- 답변 대기 개수 ---
  async function loadPending() {
    try {
      const n = await adminApi.countPendingQuestions();
      pendingBox.innerHTML = `답변 대기 질문 <b>${n}</b>개 <a class="btn" href="admin-questions.html">질문 관리로 이동</a>`;
    } catch (err) {
      pendingBox.textContent = adminErrorMessage(err);
    }
  }

  // --- 데이터 다시 불러오기 (페르소나 전체 + 페르소나별 경험 기록 전체) ---
  async function reload() {
    personaBox.innerHTML = LOADING_HTML;
    expBox.innerHTML = LOADING_HTML;
    try {
      personas = await adminApi.listPersonas();
      const lists = await Promise.all(personas.map((p) => adminApi.listAllExperiencesByPersona(p.personaId)));
      experiences = lists.flat();
    } catch (err) {
      showError(personaBox, err);
      expBox.innerHTML = "";
      return;
    }
    // 필터 선택지 (선택값 유지)
    const keep = filterSelect.value;
    filterSelect.innerHTML =
      '<option value="">전체 페르소나</option>' +
      personas.map((p) => `<option value="${esc(p.personaId)}">${esc(p.name)}</option>`).join("");
    filterSelect.value = personas.some((p) => p.personaId === keep) ? keep : "";
    // 작성 폼의 페르소나 선택지
    document.getElementById("ef-persona").innerHTML = personas
      .map((p) => `<option value="${esc(p.personaId)}">${esc(p.name)}</option>`)
      .join("");
    drawPersonas();
    drawExperiences();
  }

  // --- 페르소나 목록 ---
  function drawPersonas() {
    personaBox.innerHTML =
      personas
        .map(
          (p) => `
        <div class="block admin-item">
          <div>
            <h3>${esc(p.name)}</h3>
            <p>${esc(p.description)}</p>
            <p class="meta">경험 기록 ${p.experienceCount}개 / 생성일 ${formatDate(p.createdAt)}</p>
            ${tagsHtml(p.tags)}
          </div>
          <div class="admin-actions">
            <button class="btn" data-edit-persona="${esc(p.personaId)}">수정</button>
            <button class="btn" data-delete-persona="${esc(p.personaId)}">삭제</button>
          </div>
        </div>`
        )
        .join("") || '<p class="empty">등록된 페르소나가 없습니다</p>';
  }

  // --- 경험 기록 목록 (페르소나 필터, 최신 작성순 / 조회순) ---
  function drawExperiences() {
    const nameOf = personaNameMap(personas);
    let list = experiences.filter((e) => !filterSelect.value || e.personaId === filterSelect.value);
    list = [...list].sort(byLatest);
    if (sortSelect.value === "views") list.sort((a, b) => b.viewCount - a.viewCount || byLatest(a, b));

    expBox.innerHTML =
      list
        .map(
          (e) => `
        <div class="block admin-item">
          <div>
            <h3>${esc(e.title)}</h3>
            <p class="meta">${esc(nameOf[e.personaId] || "")} / 생성일 ${formatDate(e.createdAt)} / 공감 ${e.likeCount} / 조회 ${e.viewCount}</p>
            ${tagsHtml(e.tags)}
          </div>
          <div class="admin-actions">
            <button class="btn" data-edit-exp="${esc(e.experienceId)}">수정</button>
            <button class="btn" data-delete-exp="${esc(e.experienceId)}">삭제</button>
          </div>
        </div>`
        )
        .join("") || '<p class="empty">등록된 경험 기록이 없습니다</p>';
  }

  filterSelect.onchange = drawExperiences;
  sortSelect.onchange = drawExperiences;

  // ----- 페르소나 작성/수정 폼 -----
  const pForm = document.getElementById("persona-form");
  const pMsg = document.getElementById("pf-message");
  let editingPersonaId = null; // null이면 새로 작성

  function openPersonaForm(p) {
    editingPersonaId = p ? p.personaId : null;
    document.getElementById("pf-title").textContent = p ? "페르소나 수정" : "새 페르소나";
    document.getElementById("pf-name").value = p ? p.name : "";
    document.getElementById("pf-description").value = p ? p.description : "";
    document.getElementById("pf-tags").value = p ? p.tags.join(", ") : "";
    pMsg.textContent = "";
    pForm.hidden = false;
    pForm.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  document.getElementById("new-persona-btn").onclick = () => openPersonaForm(null);
  document.getElementById("pf-cancel").onclick = () => (pForm.hidden = true);

  pForm.onsubmit = async (ev) => {
    ev.preventDefault();
    const input = {
      name: document.getElementById("pf-name").value.trim(),
      description: document.getElementById("pf-description").value.trim(),
      tags: parseTags(document.getElementById("pf-tags").value),
    };
    // 화면에서 먼저 검사 (서버도 같은 규칙으로 한 번 더 검사)
    if (input.name.length < 1 || input.name.length > 20) return (pMsg.textContent = "이름은 1~20자로 입력해주세요");
    if (input.description.length < 1 || input.description.length > 50) return (pMsg.textContent = "한 줄 설명은 1~50자로 입력해주세요");
    if (input.tags.length > 3) return (pMsg.textContent = "대표 태그는 최대 3개입니다");

    pMsg.textContent = "저장 중...";
    try {
      if (editingPersonaId) await adminApi.updatePersona(editingPersonaId, input);
      else await adminApi.createPersona(input);
      pForm.hidden = true;
      showToast("페르소나를 저장했습니다");
      await reload();
    } catch (err) {
      console.error(err);
      pMsg.textContent = adminErrorMessage(err);
    }
  };

  // ----- 경험 기록 작성/수정 폼 -----
  const eForm = document.getElementById("experience-form");
  const eMsg = document.getElementById("ef-message");
  let editingExperienceId = null;

  function openExperienceForm(e) {
    editingExperienceId = e ? e.experienceId : null;
    document.getElementById("ef-title-label").textContent = e ? "경험 기록 수정" : "새 기록 작성";
    const personaSelect = document.getElementById("ef-persona");
    personaSelect.value = e ? e.personaId : filterSelect.value || (personas[0] && personas[0].personaId) || "";
    personaSelect.disabled = !!e; // 수정 시 페르소나는 바꾸지 않음 (기록 수 증감 유지)
    document.getElementById("ef-title").value = e ? e.title : "";
    document.getElementById("ef-start").value = e ? e.startDate : "";
    document.getElementById("ef-end").value = e && e.endDate ? e.endDate : "";
    document.getElementById("ef-content").value = e ? e.content : "상황: \n과정: \n결과: ";
    document.getElementById("ef-tags").value = e ? e.tags.join(", ") : "";
    eMsg.textContent = "";
    eForm.hidden = false;
    eForm.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  document.getElementById("new-experience-btn").onclick = () => {
    if (personas.length === 0) return showToast("먼저 페르소나를 만들어주세요");
    openExperienceForm(null);
  };
  document.getElementById("ef-cancel").onclick = () => (eForm.hidden = true);

  eForm.onsubmit = async (ev) => {
    ev.preventDefault();
    const fields = {
      title: document.getElementById("ef-title").value.trim(),
      content: document.getElementById("ef-content").value.trim(),
      startDate: document.getElementById("ef-start").value,
      endDate: document.getElementById("ef-end").value || null,
      tags: parseTags(document.getElementById("ef-tags").value),
    };
    if (!editingExperienceId && !document.getElementById("ef-persona").value) return (eMsg.textContent = "페르소나를 선택해주세요");
    if (fields.title.length < 1 || fields.title.length > 50) return (eMsg.textContent = "제목은 1~50자로 입력해주세요");
    if (!fields.startDate) return (eMsg.textContent = "시작일을 입력해주세요");
    if (fields.endDate && fields.endDate < fields.startDate) return (eMsg.textContent = "종료일은 시작일 이후여야 합니다");
    if (fields.content.length < 1 || fields.content.length > 1000) return (eMsg.textContent = "내용은 1~1000자로 입력해주세요");
    if (fields.tags.length > 5) return (eMsg.textContent = "태그는 최대 5개입니다");
    if (fields.tags.some((t) => t.length > 10)) return (eMsg.textContent = "태그는 각각 10자 이내로 입력해주세요");

    eMsg.textContent = "저장 중...";
    try {
      if (editingExperienceId) await adminApi.updateExperience(editingExperienceId, fields);
      else await adminApi.createExperience({ personaId: document.getElementById("ef-persona").value, ...fields });
      eForm.hidden = true;
      showToast("경험 기록을 저장했습니다");
      await reload();
    } catch (err) {
      console.error(err);
      eMsg.textContent = adminErrorMessage(err);
    }
  };

  // ----- 목록의 수정/삭제 버튼 (이벤트 위임) -----
  personaBox.onclick = async (ev) => {
    const editId = ev.target.dataset.editPersona;
    const delId = ev.target.dataset.deletePersona;
    if (editId) openPersonaForm(personas.find((p) => p.personaId === editId));
    if (delId) {
      const p = personas.find((x) => x.personaId === delId);
      if (p.experienceCount > 0) return showToast(ADMIN_ERROR_MESSAGES.PersonaHasExperiences);
      if (!confirm(`페르소나 "${p.name}"을(를) 삭제할까요?`)) return;
      try {
        await adminApi.deletePersona(delId);
        showToast("페르소나를 삭제했습니다");
        await reload();
      } catch (err) {
        showToast(adminErrorMessage(err));
      }
    }
  };

  expBox.onclick = async (ev) => {
    const editId = ev.target.dataset.editExp;
    const delId = ev.target.dataset.deleteExp;
    if (editId) openExperienceForm(experiences.find((e) => e.experienceId === editId));
    if (delId) {
      const e = experiences.find((x) => x.experienceId === delId);
      if (!confirm(`경험 기록 "${e.title}"을(를) 삭제할까요?\n관련 공감 내역도 함께 삭제됩니다.`)) return;
      try {
        await adminApi.deleteExperience(delId);
        showToast("경험 기록을 삭제했습니다");
        await reload();
      } catch (err) {
        showToast(adminErrorMessage(err));
      }
    }
  };

  loadPending();
  await reload();
}

// =====================================================================
// S08 질문 관리: 상태별 필터(기본 답변대기), 답변 작성/수정, 숨김, 삭제
// =====================================================================
async function renderAdminQuestions() {
  if (!(await requireAdmin())) return;
  renderAdminBar("admin-questions.html");

  const listBox = document.getElementById("aq-list");
  const moreBtn = document.getElementById("aq-more-btn");
  const statusButtons = document.getElementById("aq-status");
  const STATUS_LABELS = { PENDING: "답변대기", ANSWERED: "답변완료", HIDDEN: "숨김" };

  let status = "PENDING";
  let nextToken = null;
  let items = []; // 현재 상태에서 불러온 질문들
  let nameOf = {};

  try {
    nameOf = personaNameMap(await adminApi.listPersonas());
  } catch (err) {
    console.error(err); // 페르소나 이름은 없어도 목록은 보여줌
  }

  function drawStatusButtons() {
    statusButtons.innerHTML = Object.entries(STATUS_LABELS)
      .map(([key, label]) => `<button class="btn" data-status="${key}" ${key === status ? 'aria-pressed="true"' : ""}>${label}</button>`)
      .join(" ");
  }

  function questionHtml(q) {
    const answered = q.status === "ANSWERED";
    return `
      <section class="block admin-question" data-id="${esc(q.questionId)}">
        <p class="meta">${esc(q.nickname)} / ${esc(nameOf[q.personaId] || "")} / 등록 ${formatDate(q.createdAt)}
          ${answered && q.answeredAt ? ` / 답변 ${formatDate(q.answeredAt)}` : ""}</p>
        <p class="pre-line"><b>Q.</b> ${esc(q.content)}</p>
        <label>답변 (1~1000자)</label>
        <textarea rows="3" maxlength="1000" data-answer-input>${esc(q.answer || "")}</textarea>
        <div class="admin-actions" style="margin-top:8px">
          <button class="btn" data-action="answer">${answered ? "답변 수정" : "답변 등록"}</button>
          ${q.status !== "HIDDEN" ? '<button class="btn" data-action="hide">숨김</button>' : ""}
          <button class="btn" data-action="delete">삭제</button>
        </div>
      </section>`;
  }

  function drawList() {
    listBox.innerHTML =
      items.map(questionHtml).join("") || `<p class="empty">${STATUS_LABELS[status]} 질문이 없습니다</p>`;
    moreBtn.hidden = !nextToken;
  }

  async function load(append) {
    if (!append) {
      listBox.innerHTML = LOADING_HTML;
      items = [];
      nextToken = null;
    }
    moreBtn.disabled = true;
    try {
      const page = await adminApi.listQuestionsByStatus(status, 20, append ? nextToken : null);
      items = items.concat(page.items);
      nextToken = page.nextToken;
      drawList();
    } catch (err) {
      showError(listBox, err);
    } finally {
      moreBtn.disabled = false;
    }
  }

  statusButtons.onclick = (ev) => {
    const key = ev.target.dataset.status;
    if (!key || key === status) return;
    status = key;
    drawStatusButtons();
    load(false);
  };
  moreBtn.onclick = () => load(true);

  // 답변 / 숨김 / 삭제 버튼 (이벤트 위임)
  listBox.onclick = async (ev) => {
    const action = ev.target.dataset.action;
    if (!action) return;
    const box = ev.target.closest(".admin-question");
    const id = box.dataset.id;
    const btn = ev.target;

    try {
      if (action === "answer") {
        const answer = box.querySelector("[data-answer-input]").value.trim();
        if (answer.length < 1 || answer.length > 1000) return showToast("답변은 1~1000자로 입력해주세요");
        btn.disabled = true;
        await adminApi.answerQuestion(id, answer);
        showToast("답변을 저장했습니다. 질문함 공개 목록에 표시됩니다");
      } else if (action === "hide") {
        btn.disabled = true;
        await adminApi.hideQuestion(id);
        showToast("질문을 숨겼습니다");
      } else if (action === "delete") {
        if (!confirm("이 질문을 삭제할까요? 되돌릴 수 없습니다.")) return;
        btn.disabled = true;
        await adminApi.deleteQuestion(id);
        showToast("질문을 삭제했습니다");
      }
      await load(false); // 상태가 바뀐 질문은 현재 목록에서 빠지거나 갱신됨
    } catch (err) {
      console.error(err);
      showToast(adminErrorMessage(err));
      btn.disabled = false;
    }
  };

  drawStatusButtons();
  load(false);
}
