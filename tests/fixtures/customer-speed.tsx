import { createRoot } from "react-dom/client";
import { DirectChats } from "../../src/components/direct-chats";
import { OwnedCollection } from "../../src/components/owned-collection";
import { TeamEditor } from "../../src/components/personal-team";
import { PublicGameplay } from "../../src/components/public-gameplay";

const screen = new URLSearchParams(location.search).get("screen");
const root = createRoot(document.getElementById("root")!);
if (screen === "chat") root.render(<DirectChats viewer="member" initialPeer="peer" />);
if (screen === "cards") root.render(<OwnedCollection member="member" />);
if (screen === "team") root.render(<TeamEditor sport="afl" mode="SALARY_CAP" />);
if (screen === "results") root.render(<PublicGameplay sport="afl" surface="results" />);
