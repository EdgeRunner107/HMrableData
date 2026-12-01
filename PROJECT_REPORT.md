# 후원 유형별 통계·후원자 목록 구현 결과

작성일: 2026-12-01 (Asia/Seoul).

## 현재 상태

카드 3개와 후원자 목록 3개를 구현했다. 프로젝트 소유자가 `donation_rable.amount` 자체가 실제 원화 금액(KRW)임을 확인했다. 엑셀 컬럼명 `개수`와 관계없이 환산 없이 원본 금액을 사용한다. 신규 카드·목록·유형별 합계는 천 단위 쉼표와 `원`으로 표시하고, 기존 게임점수·기여도 및 전체 후원자 목록의 `점` 표시와 계산은 유지한다. 금액 단위 확정 이후 아래 검증을 모두 재실행하여 통과했다. 신규 카드·목록·배지·하단 합계의 원화 표시와 기존 전체 목록의 점수 표시를 명시적으로 검증했다. 기존 GitHub main → Vercel 배포 경로를 사용한다.

## 구현 및 실제 데이터

- `donation_rable`을 읽는 기존 `GET /supabase-data-rable` 응답의 `type` 필드를 사용한다. 2026-12-01 읽기 전용 조회 기준 시즌1 428건: `계좌후원` 159건, `투네이션` 258건, `펀네이션` 11건. 시즌2·3은 각각 0건이다.
- 확인된 한글 유형명만 공백 제거 후 비교한다. 확인되지 않은 영문 별칭이나 다른 문자열을 추측하여 매핑하지 않는다. 현재 실제 미분류·음수 유형값은 없다. 이후 알 수 없는 값은 기존 전체 점수·목록에는 남기고 신규 유형 집계에서는 제외한다.
- 현재 선택된 팀·시즌·회차·멤버로 이미 필터된 `selectedRows`를 `useMemo`로 한 번 집계한다. 추가 API 요청 없이 상단 카드와 하단 목록이 같은 결과를 사용한다. 검색과 기존 100행 페이지네이션은 신규 집계 범위를 줄이지 않는다.
- 닉네임과 아이디의 기존 키 규칙을 유지한다. 같은 유형 내 동일 후원자를 합산하고 부호 있는 합계의 내림차순으로 정렬한다. 유형별 후원자 수를 기존 전체 후원자 수에 합산하지 않는다.
- 원본 정수를 `BigInt`로 합산하여 큰 DB 정수와 합계의 정밀도를 유지한다. 음수는 부호를 유지하며 절댓값을 적용하지 않는다. null·빈 값은 0, 잘못된 숫자나 정밀도가 손실된 숫자는 `금액 확인 필요`로 표시한다.
- 유형별 데이터가 없어도 카드·목록·0명·0 합계·빈 내역 안내를 유지한다. 기존 로딩·오류 분기는 변경하지 않았다.
- 기존 카드 영역 뒤 별도 3열 카드 행, 전체 후원자 표 뒤 계좌후원 → 투네이션 → 펀네이션 목록을 배치했다. 각 표에 합계 행을 포함한다. 아이콘·색상·배경·테두리는 기존 스타일을 사용한다.
- 기존 점수 계산·검색·정렬·표·업로드·Top200·시간별 그래프·API·Supabase·인증·백엔드·배포 설정은 변경하지 않았다. 조회 배너에는 극단적으로 큰 숫자에서만 공간 부족 시 줄바꿈할 수 있는 CSS 보완을 추가했다.

실제 시즌1/직급전/박서루 조회 결과: 게임점수·기여도 각각 647,400점, 전체 후원자 12명·25건. 유형별 합계는 계좌후원 **219,500원**, 투네이션 **427,900원**, 펀네이션 **0원**이다. 첨부 이미지의 유형별 금액은 예시이므로 실제 데이터로 대체했다.

## 검증

| 항목 | 실제 실행 결과 |
| --- | --- |
| `npm test` | 31/31 통과: 기존 24개와 신규 유형 집계 7개. 중복·다중 플랫폼·음수·미분류·빈 값·큰 정수·501/1,001/10,005건 포함 |
| `npm run build` | 성공. 기존 React Router 지시문 및 큰 청크 경고는 유지 |
| `npm run test:browser` | 기존 9개 그룹 통과: 시즌/회차/멤버·검색·Top200·그래프·10,005건·관리자 501건 Mock 업로드/재조회·중복/207·프로덕션 직접 경로. pageerror 0, 실제 외부 쓰기 0 |
| `npm run test:mobile` | 기존 운영 기준 화면과 18케이스·6,822개 스타일/크기 항목 일치. 배너 줄바꿈 보완 후 재검증 통과 |
| `npm run test:donation-types` | 통과. 320·375·390·430px에서 3열 카드/세로 목록·화면 넘침 없음·큰 정수/긴 닉네임 잘림 없음, 검색 독립·조건 변경·빈 유형·전체 10,005건 집계·추가 요청 없음. console/page 오류 0 |
| `python tests/donation_types_live.py` | 실제 API 428건·8명 멤버 모두 기존 점수/후원자 수/건수와 각 유형의 후원자 순위·합계 검증 통과. 읽기 전용이며 실제 DB 쓰기 없음 |
| 타입 검사/린트 | 프로젝트에 별도 실행 명령이 정의되어 있지 않음 |

검증 결과 JSON과 스크린샷은 Git 제외 경로 `tests/artifacts/`에 있다. 주요 파일: `donation-types-results.json`, `donation-types-live-results.json`, `donation-types-live-390.png`, `donation-types-normal-{320,375,390,430}.png`, `donation-types-bigint-{320,375,390,430}.png`.

## 변경 파일·배포

- `src/pages/ViewerPage.jsx`: 기존 JSX에 공유 집계와 카드/목록 연결만 추가.
- `src/donationTypes.js`: 확인된 유형 정규화·부호 있는 정수 집계·단위/표시 공통 함수.
- `src/components/DonationTypeBreakdown.jsx`: 유형별 카드와 목록.
- `src/label.css`: 신규 영역 스타일, 큰 값 줄바꿈. 원본 `src/styles.css` 유지.
- `tests/donationTypes.test.js`, `tests/donation_types_browser.py`, `tests/donation_types_live.py`: 신규 집계·반응형·실제 API 검증.
- `tests/hm_label_integration.py`: 신규 useMemo만 원본 집계 블록 비교에서 제외. 기존 계산 코드 비교는 그대로 유지.
- `package.json`: 신규 검증 명령 등록.
- `README.md`, `PROJECT_REPORT.md`: 실행·검증·확정된 원화 단위와 배포 경로.

저장소 `https://github.com/EdgeRunner107/HMrableData.git`, 배포 브랜치 `main`, 작업 시작 HEAD `e1aab13c43164302d2f14c659845b668faf48dfb`이며 원격 변경사항이 없음을 재확인했다. 작업 관련 파일만 커밋하고 강제 Push 없이 기존 main에 반영한다. 기존 운영 주소는 `https://hmrabledata.vercel.app`이다. 최종 커밋 해시·Push 및 Vercel 상태는 작업 완료 응답에 기록한다. 백엔드·Supabase·인증·API 주소·다른 저장소·기존 배포 설정은 수정하지 않았다.

---

# 이전 작업: HM레이블 인증 제거·회차 명칭 변경 결과

작성일: 2026-11-27 (Asia/Seoul). 사용자가 이전 인증 유지 조건을 철회하고 HM레이블 전용 인증 제거와 양쪽 저장소 Push를 요청한 범위에 적용했다.

## 결과

HM레이블 관리자 업로드에서 프론트·백엔드의 비밀번호, 로그인, 토큰, 세션 의존성을 제거했다. 새 브라우저에서도 시즌 → 회차 → 엑셀 → 분석·미리보기 → 업로드 → 결과·재조회 순서로 작동한다. 요청에는 Content-Type과 기존 JSON 본문만 사용한다. 가짜 세션이나 공개 토큰으로 대체하지 않았다.

신규 표준은 **HM레이블 직급전 및 HM레이블 1~12회차**다. 목록·기본값·미리보기·POST/GET 값과 백엔드 검증·INSERT round를 일치시켰다. team은 C팀, season은 시즌1·2·3, 저장 대상은 donation_rable로 유지했다.

**실제 운영 DB에 테스트 데이터를 등록하지 않았다.** 저장·INSERT 본문·재조회 검증은 Mock DB/브라우저 결과다. 운영에서는 인증 없는 빈 POST의 400, 삭제된 인증 API의 404와 데이터 GET을 확인했다.

## 경로와 변경 파일

프론트: `C:/Users/user/Desktop/new/HMrable/front/HM-LABEL`, 원격 https://github.com/EdgeRunner107/HMrableData.git, 브랜치 **main**.

백엔드: 이력이 있는 안전한 작업 저장소 `C:/Users/user/Desktop/new/HMrable/back/ASG-B2-work`, 원격 https://github.com/EdgeRunner107/ASG-B2.git, 브랜치 **master**. Render에서도 실제 운영 브랜치가 master인 것을 확인했다. .git이 없는 ASG-B2-master는 수정하지 않았다.

백엔드 변경 파일(3개):

- `index.js`: HM레이블 인증 코드 삭제, 회차 표준·검증, 구/신 명칭 조회 호환성.
- `tests/rable.test.cjs`: 인증 없는 실제 라우트, 신규 명칭 INSERT, 혼합 회차 조회·집계 검증.
- `HM_RABLE_RELEASE.md`: API·환경변수·명칭·검증 문서.

프론트 변경 파일(11개):

- `src/api/adminAuth.js`: 삭제. loginAdmin/getAdminSession/subscribeAdminSession/logoutAdmin과 메모리 토큰 상태 제거.
- `src/api/uploads.js`: 세션 검사·401/403 로그아웃·Authorization 삭제. 데이터 검증 실패 등 확실한 미저장 응답 처리와 업로드 워크플로 유지.
- `src/newDataConfig.js`: 직급전·12개 회차 명칭 변경, ADMIN_LOGIN_URL 제거.
- `src/pages/AdminPage.jsx`: 인증 오류와 연관되던 공통 추가 문구 제거. 기존 UI 유지.
- `src/preview/data.js`: 공통 회차 목록 재사용.
- `tests/api.test.js`: 새 명칭과 인증과 무관한 사전 검증 실패의 수동 재시도 검증.
- `tests/hm_label_integration.py`: 빈 저장소·쿠키에서 인증 없이 501건 요청/재조회·207·중복 차단·직급전 검증.
- `tests/mobile_compare.py`: 원본 HM크루와 제품 HM레이블 명칭을 분리해 UI 비교 유지.
- `README.md`, `reference/README.md`, `PROJECT_REPORT.md`: 현재 흐름·결과.

## 인증 제거

비밀번호 입력창·로그인 모달·로그아웃 버튼·인증 표시·버튼 비활성화는 이전 UI 작업에서 제거되어 있었다. 이번에는 남아 있던 실제 요청 차단과 세션 모듈까지 제거했다. 인증 관련 localStorage/sessionStorage나 VITE 인증 변수는 추가하지 않았다. 기존 localStorage 업로드 지문은 중복 방지 기능이므로 유지했다.

백엔드에서 HM레이블만 사용하는 requireRableAdmin, rableAuthConfig, rableEqual, 로그인 실패 제한, HMAC 토큰 발급·검증·만료, POST /admin-rable/login, GET /admin-rable/session을 삭제했다. 업로드는 checkSupabase → 기존 중복 처리 → 전체 사전 검증 → 저장 흐름이다.

더 이상 필요하지 않은 환경변수는 **HM_RABLE_ADMIN_PASSWORD**, **HM_RABLE_TOKEN_SECRET**이다. 코드 의존성만 제거했으며 실제 Render 변수는 읽거나 삭제·변경하지 않았다. 설정 유무와 무관하게 동작한다. Supabase 연결 인증·공통 미들웨어·기존 H/M 정책은 유지했다. node:crypto는 중복 지문에 필요해 유지한다.

## 회차와 데이터 호환성

변경 전: HM크루 직급전 및 HM크루 1~12회차. 변경 후: HM레이블 직급전 및 HM레이블 1~12회차. 최대 회차는 유지한다. 별도 회차 추가 버튼은 원래 없고 공통 설정에서 목록을 자동 생성하는 구조다. 그 생성 정의·기본값을 변경했다.

신규 POST는 13개 표준만 허용한다. 구명칭·공백 변형·01회차·0/13회차·다른 팀·임의 SQL 문자열은 400이다. 원본 한글과 URL 인코딩을 사용하며 API 주소와 응답 구조는 유지했다.

읽기에서는 새 명칭과 대응 구명칭을 단일 Supabase IN 조건으로 조회한다. 전체 시즌 응답도 round를 HM레이블로 정규화하므로 조회 목록·직급전 우선 정렬·회차별 집계·그래프가 같은 명칭을 사용한다. DB 행은 수정하지 않는다. ID 유일성·페이지 count·마지막 count 검증을 유지하고 각 원본 행을 한 번만 반환한다. TOP 200도 두 번 조회하거나 합산하지 않는다. 서로 다른 ID의 기존 후원 행을 임의로 삭제·중복 제거하지 않는다.

변경 전 운영 C팀 전체 GET 결과는 **0건**, HM크루도 **0건**이었다. 마이그레이션 SQL은 필요하지 않아 작성·실행하지 않았다. 구명칭 호환성은 Mock으로 검증했다. 기존 금액·이름·ID·team·season·time·기본키는 수정하지 않았다.

## 기능·UI 유지

- API /supabase-data-rable, /upload-supabase-rable, /top200-rable 및 base https://asg-b2.onrender.com 유지.
- 전체 엑셀 → 전체 JSON 1회 → 전체 사전 검증 → **100행 순차 저장** → 응답 원본·ID·건수 검사 → 같은 범위 재조회 유지.
- 10MB, 날짜·시간·금액·시즌·회차·빈 데이터 검사, C팀·donation_rable 고정, 마지막 배치·207·응답 불명 처리 유지.
- 중복 클릭·브라우저 지문·서버 지문 유지. 불명확한 응답·부분 실패를 자동 재전송하지 않는다. 서버 지문은 기존처럼 메모리이며 재시작을 넘는 영구 보장은 아니다.
- 전체 조회·화면 100행 페이지네이션, 음수·0·bigint·누적·시간대·기여도·게임점수 공식과 TOP 200 nickname 그룹·signed SUM·순위·동점 유지.
- 원본 다크 테마·JSX·CSS·헤더·로고·버튼·표·TOP 200·그래프·모바일 스크롤 유지. styles.css는 원본과 바이트 단위 동일하다.

## 검증

| 항목 | 결과 |
| --- | --- |
| backend node --check index.js | 통과 |
| node --test tests/newdata.test.cjs tests/top200.test.cjs tests/rable.test.cjs | **76/76 통과** |
| 인증 없는 Mock 서버 | 전체 서버를 인증 변수 없이 실행. 로그인·쿠키·Authorization 없이 저장 200, 무효 데이터 400, DB 미설정 500, 인증 API 404 |
| 회차 Mock/실제 SDK 전송 | 13개 명칭 INSERT JSON, 혼합 IN·정규화·팀/시즌 분리·signed SUM/건수 일치 |
| 대량 | 99·100·101·499·500·501·999·1,000·1,001·2,700·5,000·10,000·10,005건과 마지막 배치·전체 재조회·합계 |
| npm test | **24/24 통과** |
| npm run test:browser | **9개 그룹 통과**, Mock 조회 71회, pageerror 0, 실제 외부 쓰기 0 |
| 브라우저 업로드 | 신규 context·빈 localStorage/sessionStorage·쿠키 없음. 인증 요청·Authorization 없이 501건 성공/재조회, 중복 차단, 207 성공401/실패100, 시즌3 직급전 성공 |
| npm run test:mobile | **18케이스·6,822개 스타일/크기 속성 일치**. 360·375·390·393·414·430·768·1440·1920px, 페이지 가로 넘침 없음 |
| npm run build | 성공. Mock·인증 모듈 제외, SPA 직접 접근 유지 |
| 보호 경로 | 원본 H/M 17개·원본 backend archive 8개 파일 해시 일치 |
| 기존 서비스 | HM레이블 구간 앞/뒤 소스가 이전 커밋과 동일. H/M API·업로드·테이블 접근·공통 설정 변경 없음 |

브라우저 저장은 Mock이며 실제 DB 저장 완료로 보고하지 않는다. 운영 INSERT/UPDATE/DELETE는 하지 않았다. 결과 파일은 Git 제외 경로 tests/artifacts의 noauth-live-api.json, noauth-existing-rounds.json, results.json, mobile-comparison.json에 있다.

## GitHub·배포·실행

백엔드 **4034b689a045a9c9e3577deca63e0dc71330bc04**, master Push·원격 해시 일치 확인. Render Auto-Deploy **Live**, 배포 ID **dep-dc468jgjo6nc73b87p1g** 확인.

배포 후 인증 없는 빈 data[] POST가 401 대신 **400(저장할 데이터 없음)**으로 검증에 도달한다. 로그인 POST·세션 GET은 404다. 시즌1~3 신규 직급전/1/12회차·구명칭 1회차 GET과 TOP 200 모두 200/0건이다. 기존 H/M 시즌1 직급전 GET은 각각 200/353건·200/645건, TOP 200도 각각 200/200건이다.

프론트는 백엔드 Live·신규 계약 확인 후 main에 Commit/Push한다. 최종 해시·원격 반영·Vercel 상태는 최종 전달 메시지에 기록한다. 기존 Vercel(Vite / npm run build / dist / SPA rewrite), Render(npm install / node index.js / 포트·CORS·Cron·Supabase) 설정은 변경하지 않았다.

의존성·lock·버전을 바꾸거나 새 패키지를 설치하지 않았다. 기존 프론트 audit 6건(높음5/중간1), React Router use client 안내, 500KB 청크 경고는 기존 범위다. 새 빌드 오류는 없다. 백엔드 Promise-like router 안내도 기능 실패를 일으키지 않았다.

LOCALHOST: **http://127.0.0.1:5174/**

관리자: **http://127.0.0.1:5174/admin**

운영 DB 쓰기 테스트는 요청에 따라 생략했다. 실제 엑셀 등록 시 서버 결과와 재조회 검증으로 성공 여부를 표시한다. 추가 인증 연결이나 데이터 마이그레이션은 필요하지 않다.
