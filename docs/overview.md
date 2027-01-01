# 프로젝트 개요

<!-- 색인: 컨셉, 기술, 명령, 폴더 지도, 테스트 프로젝트, 공용 한계 -->

무엇을 만드는지, 무엇으로 만드는지, 어디에 무엇이 있는지 적는 지도다. 기능별 세부는 [README.md](README.md) 색인의 문서에 있다.

- **기준:** main `a16f8d1` (2026-12-26)
- **공개 사이트:** <https://agagtmdtlr.github.io/8-square-studio/>
- **관리:** 폴더 지도, 명령, 테스트 프로젝트, 공용 한계가 바뀌면 같은 변경에서 고친다. 콘텐츠 하나의 세부는 그 콘텐츠 문서에만 적는다.

## 컨셉

그래픽스 작업을 글이 아니라 직접 플레이하는 공간으로 보여 주는 개인 사이트다 ([rules.md](rules.md)의 "컨셉").

- **메인 페이지:** 게임 회사 8 Square Studio의 홈페이지를 겸한다. 첫 화면은 마우스에 반응하며 물결치는 3D 블록 밭이고, 그 아래에 Games와 Web Works 구역이 있다. Web Works에서 고른 작품은 페이지 위에 띄운다 ([content/home/studio.md](content/home/studio.md)). 전의 메인 페이지인 방 책상 장면은 작품 하나(`?content=home`)로 남았다 ([content/home.md](content/home.md)).
- **콘텐츠 (`?content=<id>`):** 잔디가 바람에 눕는 초원([content/meadow.md](content/meadow.md)), 수십만 개의 구 사이를 나는 구체 들판([content/spheres.md](content/spheres.md)), 바닥의 홀로그래피 천을 구기고 펴는 씬([content/holo.md](content/holo.md)), Crytek Sponza를 PBR로 둘러보는 씬([content/sponza.md](content/sponza.md)), 소시지 캐릭터를 돌려 보고 노는 공간([content/sausage.md](content/sausage.md)), Rapier로 상자를 쌓고 공을 던지는 시험([content/boxStack.md](content/boxStack.md)), 스타일 재질 아홉 가지를 늘어놓은 재질 격자([content/materials.md](content/materials.md)), 돌·풀·버섯과 한 몸이 된 게임기([content/overgrown.md](content/overgrown.md)), 붓으로 땅을 빚는 작은 구 행성([content/planet.md](content/planet.md)), 3D 벡터 필드를 타고 흐르는 빛 파티클([content/flowField.md](content/flowField.md)), 비 오는 못 위로 빗방울 물결이 퍼지는 씬([content/ripplePond.md](content/ripplePond.md)), 물 건너 벽처럼 선 거대한 우림과 풀밭 끝의 작은 사람이 물에 비치는 씬([content/rainforest.md](content/rainforest.md)), 숲 너머 해변에 파도가 부서지고 한 사람이 거니는 열대 해변([content/tropicalShore.md](content/tropicalShore.md)), 누르면 공이 날아와 소리를 내는 숲속 버섯 10개 건반([content/keyboard.md](content/keyboard.md)), 작업등을 끌어 점토 청년과 세트의 빛을 바꾸는 촬영장([content/claySet.md](content/claySet.md)), 한 사람을 카메라 9대로 찍어 보는 인터뷰 스튜디오([content/interviewStudio.md](content/interviewStudio.md)), 편집기에서 만드는 데이터 씬([content/scenes.md](content/scenes.md)). 지운 콘텐츠는 [content/removed.md](content/removed.md).
- **새 콘텐츠:** 씬이든 게임이든 실행 틀 위의 콘텐츠 하나로 더한다 ([engine/architecture.md](engine/architecture.md)).
- **지원 환경:** 콘텐츠 조작은 PC 브라우저의 키보드·마우스 전용이다 (2026-12-12 사용자 결정, [engine/input.md](engine/input.md)). 메인 페이지는 휴대폰에서 터치로도 쓰고 성능을 잰다 (아래 "공용 한계"의 성능). WebGPU가 없으면 안내 화면 (메인 페이지만 그래픽 없이 연다).

## 기술 구성

| 항목 | 내용 |
|---|---|
| 그래픽스 | WebGPU를 직접 부른다 (그래픽 라이브러리 없음). gpu 층 `lib/gpu/`, render 층 `lib/render/`, scene 데이터 `lib/scene/` 등으로 나뉘고 셰이더는 WGSL로 쓴다. 층마다 맡는 일은 [engine/rendering.md](engine/rendering.md) "층과 맡는 일". 공용 셰이더와 후처리는 `lib/shading/` ([lib/shading/wgsl.md](lib/shading/wgsl.md), [lib/screenPass.md](lib/screenPass.md)) |
| 물리 | 강체 물리 엔진 Rapier(WASM), 쓰는 콘텐츠만 내려받는다 ([lib/rapier.md](lib/rapier.md)) |
| 개발 도구 | TypeScript, Vite, Vitest. 편집기 패널은 lil-gui (npm 개발 의존성, 개발 서버에서만) |
| 리소스 | 그림·모델·영상은 git이 아니라 Cloudflare R2에 두고 `assets/manifest.json`으로 부른다 ([tools/assets.md](tools/assets.md)) |
| 기록 | 이 기기의 IndexedDB ([lib/save.md](lib/save.md)) |
| 배포 | `main`에 반영되면 GitHub Actions(`deploy.yml`)가 검사·빌드 뒤 GitHub Pages에 올린다. PR은 로컬·클라우드 모두 `pr.yml`이 검사·병합·배포한다 ([dev/workflow/pr.md](dev/workflow/pr.md)) |

## 명령

어느 환경에서 무엇을 하는지(포트, 저장 여부, 배포)는 [dev/environments.md](dev/environments.md)에 있다.

```bash
npm run dev                     # 개발 서버. 인자 없이 치면 vite 기본 포트 5173 (편집기 주소는 &edit 또는 ` 키)
npm run edit                    # 편집기 시작 화면(씬 목록)을 서버(25173)와 함께 연다. 이름을 주면 그 콘텐츠
npm run launch                  # 바로가기가 부르는 것. 편집기 씬 목록을 전용 창으로 열기 (launch:shortcut은 편집·지형 편집·PR 보기·빌드 보기 바로가기를 만든다)
npm run sculpt                  # 작은 행성을 편집기의 지형 도구로 열기
npm run view                    # 이 폴더를 배포본과 같은 빌드로 띄우기 (localhost:4173)
npm run demo -- [PR 번호]       # 열린 PR을 빌드해 편집기 없이 보기 (4173, 번호가 없으면 가장 최근 PR). --edit를 붙이면 편집기로 (25181)
npm test                        # 테스트 전부
npm run test:only <이름…>       # 테스트 프로젝트 몇 개만 (이름 없이 치면 목록)
npm run test:gpu                # 실제 WebGPU(Dawn)로 셰이더 컴파일·기록값 픽셀 비교 (준비: docs/lib/render/post.md "확인")
npm run shot -- [콘텐츠]         # 브라우저 없이 화면 한 장을 .shots/에 찍기 (준비 shot:setup, dev/shot.md)
npm run doc -- <문서> ["<절>"]  # 문서 목차나 한 절만 (map은 코드 지도, dev/reading.md)
npm run doc:size                # 24KB를 넘은 문서 알림 (막지 않는다)
npm run doc:index               # 문서 색인 표를 각 문서의 색인 줄로 다시 만들기 (병합 때 CI가 돌린다)
npm run build                   # 타입 검사 뒤 dist/ 생성
npm run preview                 # 빌드 결과 미리 보기 (4173)
npm run assets:status           # 로컬 시험 자리에서 고치는 리소스
npm run assets:promote -- <이름> # 고친 리소스를 R2에 올리고 목록에 적기 (작업 브랜치에서)
npm run task:start -- <feature|fix|docs>/<주제>  # 로컬 작업 시작 (dev/workflow.md)
```

## 폴더 지도

| 자리 | 내용 |
|---|---|
| `src/main.ts` | 진입점: 실행 틀에 `?content=`의 콘텐츠를 올린다(없으면 메인 페이지). 개발 서버에서는 편집기를 붙인다 |
| `src/runtime/` | 실행 틀: 프레임 고리, 놀이 상태, 원시 입력, 고정 간격, 렌더러, 조작·화면 모듈. 어떤 콘텐츠가 있는지 모른다 ([engine/architecture.md](engine/architecture.md)) |
| `src/content/` | 콘텐츠: `home/`(방 씬과 콘텐츠 목록, `home/studio/`가 메인 페이지), `meadow/`, `spheres/`, `holo/`, `sponza/`, `box-stack/`, `sausage/`, `materials/`, `overgrown/`, `planet/`, `flow-field/`, `ripple-pond/`, `square-sea/`, `rainforest/`, `tropical-shore/`, `keyboard/`, `clay-set/`, `interview-studio/`, `two-hands/`, `scenes/`(편집기에서 만든 씬 파일과 씬 실행기). 등록부 `index.ts` |
| `src/lib/` | 공용 모듈: `shading/`, `tuning/`, `editable/`, `sceneObjects/`, `heightField/`, `vectorField/`, `particles/`, `profiler/`, `culling/`, `cloth/`, `gi/`(실시간 간접광), `sky/`(대기산란 하늘), `assets/`, `save/`, `storage/`, `resourceCache/`, `ransomText/`, `titleCard/`, `character/`, `arms/`(1인칭 두 팔과 손), `camera/`, `physics/`, `rapier/`, `math/`, `tv/`, `linkMap/`, `contentFrame/`, `handheld/`, `gpu/`(gpu 층), `render/`(render 층), `scene/`·`geometry/`·`texture/`·`gltf/`(scene 데이터) |
| `src/lib/props/`, `sound/`, `clay/`, `sceneFile/`, `lookPanel/` | 그 밖의 공용 모듈: 짓는 소리 ([lib/sound.md](lib/sound.md)), 공용 소품 ([lib/props.md](lib/props.md)), 점토 재질·청년 ([lib/clay.md](lib/clay.md)), 편집기 씬 파일 읽기 ([content/scenes.md](content/scenes.md)), 배포 룩 패널 ([tools/lookPanel.md](tools/lookPanel.md)) |
| `src/editorMain.ts`, `editor.html` | 편집기 시작 화면(씬 목록)의 입구, 개발 전용 ([tools/editor/sceneList.md](tools/editor/sceneList.md)) |
| `src/editor/` | 셰이더·오브젝트 편집기, 개발 전용 ([tools/editor.md](tools/editor.md)) |
| `src/layout/` | 편집기의 추상화 보기, 개발 전용 ([tools/abstractView.md](tools/abstractView.md)) |
| `src/layers.test.ts` | 계층 가져오기 규칙 검사 ([rules.md](rules.md)의 "구조") |
| `src/measured.test.ts` | 공용 지표를 비켜 WebGPU를 바로 부르는 곳이 없는지 검사 ([lib/profiler/coverage.md](lib/profiler/coverage.md)) |
| `assets/` | 리소스 목록 `manifest.json`과 명령 안내 ([assets/README.md](../assets/README.md)) |
| `tools/` | `assets/`(리소스 명령), `git/`(작업 흐름 `task:*`, PR, 훅), `dev/`(edit 메뉴, 원클릭 실행기, PR 보기, 빌드 보기, 미리 보기 자리), `docs/`(문서 절 읽기·코드 지도·색인 표 만들기·크기 알림), `test/`(테스트 프로젝트), `tuning/`(튜닝 저장·main에 반영), `version/`(사이트 버전명), `gpu/`(실제 GPU 시험 `test:gpu`, 사진 도구 `shot`, 번들 크기 표), `textures/`(그림 리소스를 그리는 스크립트), `clay/`(점토 모양을 빚고 GLB로 굽는 공용 코드), `clay-set/`·`interview-studio/`(점토 촬영장·인터뷰 스튜디오의 모양을 빚어 파일로 굽기), `blender/`, `sponza/` |
| `.github/workflows/` | `deploy.yml`(main 검사·빌드·배포), `pr.yml`(PR 검사·색인 표 만들기·병합·배포 부르기) |
| `.claude/` | Claude Code 설정: 가드 훅(`settings.json`), 미리 보기 서버 설정(`launch.json`), 스킬 `land`·`pr`·`new-content`·`perf`·`tuning-page` ([dev/reading.md](dev/reading.md)) |
| `docs/` | 문서. [README.md](README.md) 색인부터 본다 |

## 테스트

콘텐츠는 서로 독립이라 테스트를 Vitest 프로젝트로 나눠 바꾼 곳만 돌릴 수 있다 (2026-11-28 사용자 결정, `vite.config.ts`의 `test.projects`). 로컬 흐름에서는 `npm run task:check`가 바꾼 파일로 돌릴 프로젝트를 고른다.

| 프로젝트 | 테스트 파일 | 돌리기 |
|---|---|---|
| 콘텐츠 폴더 이름 (`home`, `meadow`, `spheres`, `holo`, `sponza`, `box-stack`, `sausage`, `materials`, `overgrown`, `planet`, `flow-field`, `ripple-pond`, `square-sea`, `rainforest`, `tropical-shore`, `keyboard`, `clay-set`, `interview-studio`, `two-hands`, `scenes`) | `src/content/<이름>/**/*.test.ts` | `npm run test:only <이름>` |
| `shared` | 콘텐츠·`layers`·`repo`·`gitflow`를 뺀 나머지: `runtime/`, `lib/`, `editor/`, `layout/`, `tools/**/*.test.mjs` | `npm run test:only shared` |
| `gitflow` | `tools/git/**/*.test.mjs` (임시 저장소에서 git을 많이 돌려 느리다) | `npm run test:only gitflow` |
| `layers` | `src/layers.test.ts` (계층 규칙) | `test:only`가 늘 함께 돌린다 |
| `repo` | `tools/assets/repo.test.mjs`(git에 리소스 파일 없음, 남은 초안 없음), `tools/test/docsIndex.test.mjs`(문서 색인·링크·절 참조, `CLAUDE.md`·스킬 크기) | `test:only`가 늘 함께 돌린다 |

- 콘텐츠 프로젝트는 `tools/test/projects.mjs`가 `src/content/`의 폴더에서 만든다. 콘텐츠 폴더를 더하면 프로젝트도 저절로 생긴다.
- `test:only`는 모르는 이름을 받으면 목록을 보여 주고 실패한다.
- 입력, UI, `runtime/app.ts`는 단위 테스트가 없다. 셰이더 컴파일과 픽셀은 `npm run test:gpu`(CI에서는 돌지 않는다)로 보고, 렌더링이 바뀌면 브라우저로도 본다 ([rules.md](rules.md)의 "완료 조건").

## 공용 한계

콘텐츠 하나의 한계는 그 콘텐츠 문서에 있다.

| 항목 | 내용 |
|---|---|
| 성능 | 모바일 목표는 30fps (2026-12-14 사용자 결정). 터치 기기는 간소화판으로 그린다 ([lib/gpu.md](lib/gpu.md) "품질 등급"). 방 씬이 메인 페이지이던 때의 모바일 측정과 병목 기록은 [lib/profiler/bottlenecks.md](lib/profiler/bottlenecks.md), 휴대폰 로딩 5초 계획은 [plans/progressiveLoad.md](plans/progressiveLoad.md). 내장 그래픽 PC는 재지 않았다 |
| 리소스 주소 | R2의 r2.dev 개발 주소라 요청 수 제한이 있고 CDN 캐시를 거치지 않는다 ([tools/r2.md](tools/r2.md)) |
| 확인 못 한 것 | 실제 키보드·마우스 포인터 잠금, WebGPU가 없을 때의 안내 화면 |
