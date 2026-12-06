# Routing situations

Dense places where a route made by hand in Push Obstacles has to move what is in its way: each is a board of
Konium's own, the way the cursor goes (the dashed line, a click at each turn), and the board before and after.
They are kept as tests (`tests/push218.test.ts` plays every one of them) and drawn by `npm run routing-pictures`,
which writes this page. Top layer red, bottom layer blue, pads and vias through the board grey.

How the pushing works is told at the head of `src/model/shove.ts`.

## A route dips into six tracks at the least pitch: all six give way, one after the other

| Before | After |
|---|---|
| ![before](bundle-before.svg) | ![after](bundle-after.svg) |

The route is made without a stop.

## The same route abandoned: every track is back where it was

| Before | After |
|---|---|
| ![before](spring-before.svg) | ![after](spring-after.svg) |

The route is made without a stop.

## A free via in the way moves aside with its tracks, on both layers; on the bottom it pushes the track beside it

| Before | After |
|---|---|
| ![before](via-before.svg) | ![after](via-after.svg) |

The route is made without a stop.

## A track pushed onto a via pushes the via in its turn

| Before | After |
|---|---|
| ![before](via-chain-before.svg) | ![after](via-chain-after.svg) |

The route is made without a stop.

## Tracks with fixed pads behind them: the route pushes while there is room and is held when there is none

| Before | After |
|---|---|
| ![before](wall-before.svg) | ![after](wall-after.svg) |

The route is meant to be held here (no room).

## A differential pair in the way is pushed as a pair: the two keep the gap they ran at

| Before | After |
|---|---|
| ![before](pair-before.svg) | ![after](pair-after.svg) |

The route is made without a stop.

## The route changes layer beside tracks on the other side: its via makes room for itself there

| Before | After |
|---|---|
| ![before](own-via-before.svg) | ![after](own-via-after.svg) |

The route is made without a stop.

## Three tracks routed at once push the tracks in their way together

| Before | After |
|---|---|
| ![before](multi-before.svg) | ![after](multi-after.svg) |

The route is made without a stop.

## A differential pair being routed pushes the tracks in its way

| Before | After |
|---|---|
| ![before](pair-route-before.svg) | ![after](pair-route-after.svg) |

The route is made without a stop.

## The routing example, routed: a ground pad the autorouter left shut in is brought out by hand through the densest corner

| Before | After |
|---|---|
| ![before](example-before.svg) | ![after](example-after.svg) |

The route is made without a stop.
