# A field guide to small moons

Most moons are *not* round. Below about 400 km across, a body's own gravity is too weak to pull it into a ball, so small moons keep the **shape they were broken into**.

<img src="images/moons-e3dae4e487cf.svg" alt="Four moons: the smaller they are, the less round" width="560">

## What to look for

- **Craters**: an old surface has many, a young one few.
- **Colour**: grey rock, red dust, or bright ice.
  - Ice brightens as it is renewed from below.

## How to note one down

1. Name it, and the planet it goes around.
2. Estimate its longest and shortest sides.
3. Say how sure you are.

> Write down what you saw, not what you expected to see.

## Working out the orbit

The time of one orbit grows with the distance, as `T² ∝ a³`. In code:

```
const period = (a, mass) =>
  2 * Math.PI * Math.sqrt(a ** 3 / (6.674e-11 * mass));
```

---

## In other scripts

小さな月は丸くないことが多い。

الأقمار الصغيرة ليست كروية عادةً.
