# 짓는 소리 (lib/sound)

<!-- 색인: 짓는 소리 | `lib/sound/`, 잡음·빗방울·울림 파형, 켜고 끄기 `SoundSwitch`(M 키), 초원·Sponza 빗소리 -->

받아 온 소리 파일 없이 Web Audio로 짓는 씬 소리의 공용 조각이다. 초원([content/meadow.md](../content/meadow.md) "소리")과 Sponza([content/sponza.md](../content/sponza.md) "날씨")가 쓴다. 빗방울 못([content/ripplePond.md](../content/ripplePond.md) "소리")은 녹음을 틀고 `SoundSwitch`와 `seamless`만 쓴다.

- **기준:** main `47313f78` 위 (2026-12-31)
- **규칙:** [rules.md](../rules.md)의 "구조"

## 파일

| 자리 | 하는 일 |
|---|---|
| `noise.ts` | 고정 시드로 짓는 재료 파형: `pinkNoise`, `brownNoise`, 이음매를 없애는 `seamless`, 방울 소리 `rainPatter`(방울의 높이·길이는 `DropTone`, 기본은 잎에 듣는 `LEAF_DROPS`), 울림 `hallImpulse` |
| `soundSwitch.ts` | `SoundSwitch`: 플레이가 시작될 때 소리를 만들고, 멈추면 잦아든 뒤 쉬고, M으로 켜고 끈다. 고른 것은 넘긴 키로 브라우저에 남는다 |

## 쓰는 법

씬은 `SwitchedSound`(`fade`, `update`, `dispose`)를 지닌 소리 클래스를 만들어 `new SoundSwitch(ctx.session, 저장 키, (context) => new 소리(context))`로 넘기고 프레임마다 `update(값)`을 부른다. 소리 클래스가 `BaseAudioContext`를 받게 하면 `OfflineAudioContext`로 크기를 잴 수 있다.
