import { createRoot } from "react-dom/client";
import { useState } from "react";
import { useWorkspaceWallet, WorkspaceWalletProvider } from "../../src/components/use-workspace-wallet";
import { DealAlertSettings } from "../../src/components/offer-alert-switch";

function Balance() {
  const wallet = useWorkspaceWallet("", true);
  return <output>{wallet.value?.balance ?? "unavailable"}</output>;
}

function WalletNavigation() {
  const [member, setMember] = useState("member-a");
  const [path, setPath] = useState("/fantasy/play");
  Object.assign(window, { demoPath: path });
  return <>
    <WorkspaceWalletProvider key={member} member={member}><Balance /></WorkspaceWalletProvider>
    {["cards", "market", "profile", "play"].map(tab =>
      <button key={tab} onClick={() => setPath("/fantasy/" + tab)}>{tab}</button>
    )}
    <button onClick={() => setMember("member-b")}>Switch account</button>
  </>;
}

createRoot(document.getElementById("fixture-root")!).render(
  location.search === "?alerts" ? <DealAlertSettings /> : <WalletNavigation />
);
