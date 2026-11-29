# CLAUDE.md — 페르소나 자기소개 웹앱 (클라우드데이터베이스 과제)

## 프로젝트 개요
- 수업: 클라우드데이터베이스 (중급 수준). 교수님 주차별 공지가 최우선 기준이다.
- 한 줄 설명: 학부생 / 자격증 준비생 / 디지털 드로잉 창작자 등 여러 정체성을 페르소나별로 소개하고, 각 페르소나의 경험 기록을 공유해 방문자와 공감대를 나누는 자기소개 웹앱.
- 대표 방문자: 같은 과 동기, 새로 알게 된 사람. 겹치는 페르소나를 골라 경험 기록 2~3개를 읽고 공감을 누르거나 질문을 남긴다.

## 아키텍처
- 프론트엔드: HTML / CSS / Vanilla JS (프레임워크 없음)
- S3: 정적 파일 저장. 버킷 비공개, OAC로 CloudFront만 접근
- CloudFront: CDN, HTTPS 진입점
- AppSync (GraphQL): 방문자는 API Key, 관리자는 Cognito 토큰
- DynamoDB: DB_Persona / DB_Experience / DB_Like / DB_Question 테이블, GSI byPersona, byStatus
- Cognito: 관리자(나) 로그인
- Lambda + SNS: 새 질문 등록 시 이메일 알림

## 화면 명세 (멀티페이지)
| ID | 페이지 | 표시 정보 |
|---|---|---|
| S01 | Home | 한 줄 소개, 대표 이미지, 페르소나 바로가기 카드(이름, 태그), 최근 경험기록 3개 |
| S02 | 소개 | 프로필 이미지, 이름, 소속, 한 줄 소개, 관심 키워드(선호/불호) |
| S03 | 페르소나 목록 | 카드(이름, 한 줄 설명, 기록 수, 태그), 태그 필터 |
| S04 | 페르소나 상세 | 이름, 소개, 태그, 생성일, 경험 기록 목록(제목, 태그, 공감/조회수), 정렬(최신순/공감순) |
| S05 | 경험기록 상세 | 제목, 생성일, 경험 기간, 상황/시도/결과, 공감/조회수, 공감 버튼 |
| S06 | 질문함 | 질문 작성(닉네임, 페르소나, 내용), 답변완료 질문/답변 목록 |
| S07 | 기록 관리 (관리자) | 페르소나/기록 작성, 수정, 삭제 |
| S08 | 질문 관리 (관리자) | 상태별 필터(답변대기/답변완료/숨김), 답변 작성, 삭제 |

## 핵심 규칙
- S04: 기본 최신순, 공감순 동률이면 최신순. 처음 5개, 더보기 시 10개. 기록 없으면 "아직 등록된 경험 기록이 없습니다"
- S05: 공감은 브라우저당 기록 1개에 1회. 공감했으면 버튼은 "공감함", 공감함 상태에서 버튼을 다시 누르면 "이미 공감한 기록입니다"를 일회성 안내(5초 뒤 사라짐)로 표시
- S06: 닉네임 2~20자, 페르소나 필수, 내용 10~500자, 공백만 입력 불가. 답변완료 질문만 최신순 공개

---

## 작업 지침

### 해야 할 것
1. S01~S06 방문자 화면 + 관리자 로그인(login.html), S07 기록 관리(admin.html), S08 질문 관리(admin-questions.html)
2. 페르소나/경험기록/질문 데이터는 AppSync GraphQL API(`js/api.js`, fetch + x-api-key 헤더)로 조회. 스키마는 `docs/schema.graphql` 기준. S01/S02의 프로필은 `js/data.js`의 `profile`, `seed*` 배열은 DB 초기 입력 참고용 (**사용자가 직접 적을것임**)
3. 코드 작성 시 사용자가 언제든지 자유롭게 수정 가능하도록 코드 가독성이 좋게 작성할것
4. 페이지 간 링크 이동은 쿼리스트링 사용 (예: `persona.html?id=p1`)
5. GitHub 저장소에 커밋 / push --> 단 수행 전 진행여부 물어보고 진행할것
6. S3 업로드와 CloudFront 설정은 사용자가 콘솔에서 직접 진행. 필요하면 AWS CLI 명령어만 안내
7. css : 모든 페이지가 동일한 서식 공유하도록 할것 (글씨체, 제목/소제목 등 폰트 크기, 배경색, 버튼/블록 디자인 등) >> 한색계열 밝은 회색=배경색, 버튼/블록에는 round를 조금 주고 검정색에 가까운 테두리선 넣을것. 나머지는 자유롭게 작성


### 하지 말 것
- Amplify 등 AWS SDK 도입 금지 (AppSync는 fetch + x-api-key 헤더로 호출)
- React / Vue / 번들러 도입 금지
- S3 버킷 퍼블릭 공개, S3 정적 웹사이트 호스팅 기능 사용 금지 (OAC 방식 유지)
- AWS 자격 증명(Access Key 등)을 파일이나 커밋에 포함 금지

### 폴더 구조
```
/
├── index.html        # S01
├── about.html        # S02
├── personas.html     # S03
├── persona.html      # S04
├── experience.html   # S05
├── questions.html    # S06
├── login.html        # 관리자 로그인 (Cognito)
├── admin.html        # S07 기록 관리
├── admin-questions.html # S08 질문 관리
├── css/style.css
├── js/config.js      # AppSync 엔드포인트 / API 키 자리
├── js/api.js         # AppSync GraphQL 호출
├── js/data.js        # 프로필 + DB 초기 입력용 샘플 데이터
├── js/app.js         # 렌더링 로직
├── js/auth.js        # Cognito 로그인 + 관리자용 AppSync 호출(Authorization 헤더)
├── js/admin.js       # 관리자 화면 렌더링
├── docs/schema.graphql
├── images/
└── README.md
```

### 배포 참고 (사용자가 실행)
```bash
aws s3 sync . s3://<버킷이름> --exclude ".git/*" --exclude "CLAUDE.md" --exclude "README.md"
aws cloudfront create-invalidation --distribution-id <배포ID> --paths "/*"
```

## 작업 규칙
- 응답과 주석은 한국어로 작성
- 문서나 주석에서 가운뎃점(·) 대신 / 사용
- 커밋 메시지 형식: `feat: S01 Home 화면 추가` 처럼 화면 ID를 포함
- 작업 단위마다 무엇을 바꿨는지 짧게 요약하고 커밋 여부를 물어볼 것
