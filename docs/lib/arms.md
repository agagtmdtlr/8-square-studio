# 1인칭 팔 (lib/arms)

<!-- 색인: 1인칭 팔과 손 | `lib/arms/`, `FirstPersonArms`, 손가락, 누르기 `PressMotion`, 쥐기 `GripMotion`, 돌리기 `TurnMotion`, 살갗 재질 `skin`, 리소스 `arms/left` -->

눈 기준의 목표(손목 자리, 손 방향, 손가락 굽힘)로 두 팔과 손을 움직이고 그린다. 첫 쓰임은 [content/twoHands.md](../content/twoHands.md).

- **기준:** main `bb4d3ce7` 위 (2027-01-01)
- **규칙:** [rules.md](../rules.md)의 "구조", "리소스"

## 파일

| 자리 | 하는 일 |
|---|---|
| `pose.ts` | 두 마디 IK, 손가락 마디의 회전. 모델을 모르고 묶은 자세(`ArmRest`)만 받는다 |
| `motion.ts` | `ArmsMotion`: 숨쉬기, 시점 지연, 뻗기와 쥐기. 손 모양 `RELAXED`·`OPEN`·`FIST` |
| `press.ts` | `PressMotion`: 검지로 누르기. `fingertip`, `pressDepth` |
| `grip.ts` | `GripMotion`: 가로 막대 쥐기. 손 모양 `GRASP` |
| `turn.ts` | `TurnMotion`: 다이얼을 세 손가락으로 집어 돌리기. 손 모양 `PINCH` |
| `armModel.ts` | `FirstPersonArms`: GLB를 읽어 왼팔과 거울로 뒤집은 오른팔을 만들고 뼈에 자세를 넣는다 |
| `skinMaterial.ts` | 살갗 재질 `skin` |

## 자세

- 좌표는 눈 기준(+X 오른쪽, +Y 위, -Z 앞, 미터)이다. 손 모양의 각은 묶은 자세에 더하는 도(°)이고, 네 값은 첫·가운데·끝 마디와 벌림(+가 엄지 쪽)이다.
- 팔뚝의 비틀림은 두 뼈가 0.25와 0.8로 나눠 갖는다. 손목 한 곳에서 돌면 살이 사탕 껍질처럼 꼬인다.
- 쥘 때 끝 마디는 가운데 마디의 약 2/3만큼 굽는다 (Rijpkema, Girard 1991, "Computer animation of knowledge-based human grasping").
- 손가락이 새끼부터 조금씩 늦게 감긴다 (`GRIP_DELAY`).

## 누르기

- 손끝이 갈 곳을 정하고, 푼 자세에서 잰 손목→손끝 거리로 손목 자리를 거꾸로 구한다.
- 다가가기(손끝이 3.5cm 위에 선다)가 끝나야 누르기가 시작되고, 뗄 때는 손끝부터 든다. 다가갈 때는 누르는 면의 위쪽으로 둥글게 간다.
- 팔 길이의 93%로 모자라면 몸을 기울이듯 어깨를 최대 37cm 내민다. 그보다 먼 것은 닿지 않는다.

## 쥐기

- 손을 펴고 손등 쪽에서 내려앉은 뒤 손가락을 감는다. 놓을 때는 손가락부터 편다. 막대가 움직이면 손목이 그대로 따라간다.
- `GRASP`는 반지름 1.6cm 막대에 맞춘 굽힘이다. 굵기가 다르면 다시 맞춘다. 막대를 받치는 대는 중지와 약지 사이로 지난다 (`GRASP_AT.outward`). 대가 양 끝에 있으면 `goal`의 `outward`로 손을 가운데에 둔다.
- 먼 막대는 몸을 41cm까지 내밀어 쥔다.

## 돌리기

- 엄지·검지·중지로 꼭지의 옆을 집고, 손목까지 축을 따라 돈다. 손 모양 `PINCH`와 손목 자리는 실제 팔 모델의 꼭짓점으로 살갗이 반지름 2.5cm, 높이 3.4cm 꼭지에 닿고 파고들지 않게 맞춘 값이다. 크기가 다르면 다시 맞춘다.
- 손은 가운데에서 양쪽으로 0.62라디안까지 돈다 (`TURN_REACH`). 더 돌리려 하면 손가락을 벌리고 반대쪽으로 되돌아가 다시 집는다.
- 가운데에서 손이 향하는 쪽은 어깨에서 꼭지로 가는 쪽이고, 팔꿈치를 바깥으로 들어 손목이 꺾이지 않는다. 몸은 38cm까지 내민다.

## 살갗

공용 PBR에 막(`coat`)을 단다. 빛과 그늘의 경계를 채널마다 다르게 감싸 붉은 띠를 만들고, 그 몫을 공용 PBR의 `coatLight`로 더한다. Penner 2011의 미리 적분한 살갗 음영을 표 없이 어림한 것이다. `coatLight`는 쓰지 않는 재질에서 0이다.

## 모델

리소스 `arms/left`(GLB, 꼭짓점 33,745, 2048 그림 셋)를 `tools/blender/firstPersonArms.py`가 만든다: 몸에서 왼팔을 떼어 두 번 나누고, UV를 다시 채우고, 마디 주름·손금·힘줄·핏줄·살결을 법선과 거칠기에 굽는다.

- **원본:** MakeHuman의 몸, 모양, 뼈대와 무게([MPFB](https://extensions.blender.org/add-ons/mpfb/) 2.0.18의 `data/`)와 피부 그림([MakeHuman system assets](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html)의 `young_lightskinned_male_diffuse3`). 모두 CC0 1.0 ([라이선스](https://static.makehumancommunity.org/about/license.html)). MPFB의 코드(GPL)는 쓰지 않았다.
- 쓰는 파일만 묶은 zip이 비공개 리소스 `arms-source`다.

## 고칠 곳과 함정

- 오른팔은 왼팔을 뒤집은 것이라 벌림 축의 부호가 반대다 (`spreadAxis`).
- 빠른 확인은 스크립트에 `--size 1024`, 굽은 결과만 보려면 `--preview <폴더>`.
