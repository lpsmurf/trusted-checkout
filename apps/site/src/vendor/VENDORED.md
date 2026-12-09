# Vendored components

Copied from upstream source, with upstream logic kept. Each file starts with a one-line header naming its origin.

| File | Upstream | Commit | Licence | Changes |
|---|---|---|---|---|
| reactbits/Threads.tsx | React Bits, Threads-TS-TW (github.com/DavidHDev/react-bits) | c58b18c20c0ef0e22a22b01fec3ae2ff59f5d5e3 | MIT with Commons Clause | header only |
| reactbits/DecryptedText.tsx | React Bits, DecryptedText-TS-TW | c58b18c20c0ef0e22a22b01fec3ae2ff59f5d5e3 | MIT with Commons Clause | header only |
| reactbits/CountUp.tsx | React Bits, CountUp-TS-TW | c58b18c20c0ef0e22a22b01fec3ae2ff59f5d5e3 | MIT with Commons Clause | header only |
| reactbits/AnimatedList.tsx | React Bits, AnimatedList-TS-TW | c58b18c20c0ef0e22a22b01fec3ae2ff59f5d5e3 | MIT with Commons Clause | header only, restyled from outside through its CSS variables |
| reactbits/SpotlightCard.tsx | React Bits, SpotlightCard-TS-TW | c58b18c20c0ef0e22a22b01fec3ae2ff59f5d5e3 | MIT with Commons Clause | header only |
| smoothui/accordion.tsx | SmoothUI, components/accordion/accordion.radix.tsx (github.com/educlopez/smoothui) | 37addd74621bbfff175a2bad5fbb5cd885df6ef6 | MIT | import paths |
| smoothui/tabs.tsx | SmoothUI, components/tabs/tabs.radix.tsx | 37addd74621bbfff175a2bad5fbb5cd885df6ef6 | MIT | import paths |
| smoothui/use-active-tab-indicator.ts | SmoothUI, components/tabs/use-active-tab-indicator.ts | 37addd74621bbfff175a2bad5fbb5cd885df6ef6 | MIT | header only |
| smoothui/button-copy.tsx | SmoothUI, components/button-copy/index.tsx | 37addd74621bbfff175a2bad5fbb5cd885df6ef6 | MIT | SmoothButton swapped for a native button with site styles |
| smoothui/animation.ts | SmoothUI, lib/animation.ts | 37addd74621bbfff175a2bad5fbb5cd885df6ef6 | MIT | header only |
| smoothui/springs.ts | SmoothUI, lib/springs.ts | 37addd74621bbfff175a2bad5fbb5cd885df6ef6 | MIT | header only |
| smoothui/cn.ts | SmoothUI, packages/smoothui-utils/cn.ts | 37addd74621bbfff175a2bad5fbb5cd885df6ef6 | MIT | header only |

The React Bits registry (public/r/registry.json in the upstream repository) lists Threads, DecryptedText, CountUp, AnimatedList, SpotlightCard and Stepper. It has no component named Squares, so the hero uses Threads. Stepper was not used because the flow is scroll-linked, built with motion.

The registry web hosts reactbits.dev and smoothui.dev were not reachable from the build machine, so the source came from the same files in the upstream GitHub repositories at the commits above.

Fonts: Plus Jakarta Sans, Inter and JetBrains Mono from Fontsource, SIL Open Font License 1.1.
