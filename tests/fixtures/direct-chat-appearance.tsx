import { createRoot } from "react-dom/client";
import { DirectChats } from "../../src/components/direct-chats";

createRoot(document.getElementById("root")!).render(<DirectChats viewer="member" />);
