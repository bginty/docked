import { createRoot } from "react-dom/client";
import { PublicGameplay } from "../../src/components/public-gameplay";

const sport = location.search === "?nrl" ? "nrl" : "afl";
const surface = location.pathname === "/results" ? "results" : "play";
createRoot(document.getElementById("root")!).render(
  <PublicGameplay sport={sport} surface={surface} />,
);
