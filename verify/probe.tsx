import type { CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import { SplitFlapDisplay, type SplitFlapRenderer } from "../src";
import "../src/styles.css";
const p = new URLSearchParams(location.search);
const renderer = (p.get("r") ?? "dom") as SplitFlapRenderer;
const seamLines = (Number(p.get("s") ?? "2") === 1 ? 1 : 2) as 1 | 2;
const px = Number(p.get("px") ?? "520");
const dark: Record<string,string> = {
  "--rsf-face-bg":"#1d211f","--rsf-face-color":"#f5f1e8",
  "--rsf-border":"rgb(255 255 255 / 0.14)","--rsf-border-subtle":"rgb(255 255 255 / 0.1)",
  "--rsf-bottom-edge":"#050505","--rsf-seam":"#222222","--rsf-seam-shadow":"#050505",
};
function App(){return <div style={{display:"flex",alignItems:"center",justifyContent:"center",height:"100vh"}}>
  <SplitFlapDisplay renderer={renderer} value="H" seamLines={seamLines} animate={false} startWhenVisible={false}
    style={{fontSize:`${px}px`, ...dark} as CSSProperties}/></div>;}
createRoot(document.getElementById("root")!).render(<App/>);
