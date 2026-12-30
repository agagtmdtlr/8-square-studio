# 8 Square Studio 홈 (시안)

<!-- 색인: 8 Square Studio 홈 | studio 회사 홈페이지 8x8 격자 입체 도형 게임 회사 웹 작품 그리드 글꼴 -->

사용자가 세운 게임 회사 8 Square Studio의 홈페이지를 겸해 웹 작품도 보여 주는 새 메인 시안이다 (2026-12-30 사용자 요청). `?content=studio`로 열고 진입 콘텐츠 `home`(방 씬)은 그대로다. 코드는 `src/content/home/studio/`.

- **기준:** 브랜치 시안, main 미반영
- **규칙:** [rules.md](../../rules.md) "컨셉". 이 화면은 글자를 쓴다 (회사 이름, 작품 이름, 구역 제목, 소개). 규칙 문장은 사용자가 정하면 고친다.

## 첫 화면 (정물)

8×8 입체 격자(`patterns.ts`, `gridGpuScene.ts`)가 물결처럼 움직이고 마우스에 반응한다. 공용 PBR 점토 표면과 해 그림자(`ShadowFeature`)로 그리고, 패턴은 Wave(기둥 높이), Twist(정육면체 회전), Bounce(구·원통 튕김) 셋이다. 주소 `?pattern=`이나 오른쪽 아래 단추로 고른다. 마우스 아래 칸이 솟는다. WebGPU가 없으면 CSS 도형 정물을 둔다. 움직임 줄이기 설정이면 멈춘다.
이 화면은 `content/materials`의 재질 모음(콘텐츠 안 셰이더)을 쓰지 않는다. 콘텐츠끼리 가져오지 않는 규칙이라 공용 PBR의 점토 표면을 쓴다.

## 아래 구역

Games(칸 하나: 폰들의 마을, 스토어 링크 오기 전에는 어디에도 연결하지 않음), Web Works(메인 목록 `contents.json`에서 숨김을 뺀 작품, 같은 크기 타일, 누르면 그 씬으로), About·Contact(내용 정해지기 전 빈자리).

## 글꼴

제목과 본문 모두 각지고 두꺼운 Archivo Black(영문)과 Black Han Sans(한글)이다. 둘 다 SIL OFL 1.1이라 상업 사용이 된다. npm 패키지 `@fontsource/archivo-black`, `@fontsource/black-han-sans`로 받는다 (한글은 필요한 글자 조각만 내려받는다). 외부 저작물 목록(`credits.ts`)에는 아직 올리지 않았다.
