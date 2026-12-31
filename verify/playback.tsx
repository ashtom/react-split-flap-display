import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { SplitFlapDisplay } from "../src";
import "../src/styles.css";

const renderer = new URLSearchParams(location.search).get("r") === "canvas" ? "canvas" : "webgl";

function Probe() {
  const [gap, setGap] = useState(0);
  const [mountedAt] = useState(() => performance.now());
  const [completions, setCompletions] = useState<number[]>([]);
  const [remount, setRemount] = useState(false);
  return (
    <>
      <SplitFlapDisplay
        key={Number(remount)}
        renderer={renderer}
        style={{ fontSize: "48px" }}
        alphabet=" A🚀B"
        value="A🚀B"
        hiddenColumns={[gap]}
        animate={!remount}
        timing={{ launchDelayMs: 200, durationMs: 250 }}
        onAnimationComplete={() => {
          const elapsed = performance.now() - mountedAt;
          setCompletions((times) => [...times, elapsed]);
        }}
      />
      <output style={{ display: "block" }} data-first={completions[0]}>{completions.length}</output>
      <button onClick={() => setGap(2)}>Move gap</button>
      <button onClick={() => setRemount(true)}>Mount static</button>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><Probe /></StrictMode>);
