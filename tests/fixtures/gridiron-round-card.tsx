import { createRoot } from "react-dom/client";
import { GridironRoundRoom } from "../../src/components/gridiron-round-room";
createRoot(document.getElementById("root")!).render(<GridironRoundRoom leaderboard={false} />);
