import type { CustomerSport } from "./customer-sports";

export const sportGuides = {
  afl: {
    name: "Aussie Rules",
    title: "Australian Rules Football fantasy cards",
    description: "Build a 22-player Aussie Rules fantasy team. Learn which cards fit each line, how to plan for two rucks and how to use your fantasy salary cap.",
    intro: "Build from the centre out. You need eight midfielders, but even a deep midfield can’t fill an empty ruck spot.",
    shape: ["6 backs", "8 midfielders", "6 forwards", "2 rucks"],
    count: 22, cap: "13.8 million",
    player: { name: "Nick Daicos", team: "Collingwood", position: "MID", verifiedJerseyNumber: 35 },
    play: "Start with the rucks",
    example: "Filter My Cards by RUC. If both ruck cards show the same player, you can field only one. Pick a different eligible ruck for the second spot, then use Auto Fill for the other lines.",
    tip: "Look for DEF on a card when filling a back spot. A MID card fits a midfield slot unless the picker also shows it as eligible elsewhere.",
    question: "Why can’t I use my extra forwards in defence?",
    answer: "There’s no open Flex slot in the 22. Tap a back position to see the cards you can use there. Unselected cards stay in your collection.",
  },
  nrl: {
    name: "Rugby League",
    title: "Rugby League fantasy cards",
    description: "Pick a 13-player Rugby League fantasy side with player cards. See how the forward groups work and which positions can play Flex.",
    intro: "Choose a backline, pair your halves and build a six-player forward pack. Your thirteenth pick is a Flex spot.",
    shape: ["2 fullbacks or wings", "2 centres", "2 halves", "2 edge forwards", "1 hooker or third edge by round", "3 middles", "1 Flex"],
    count: 13, cap: "8.2 million",
    player: { name: "Nathan Cleary", team: "Penrith Panthers", position: "HLF" },
    play: "Keep your options open at Flex",
    example: "If you have three different halves, put two in HLF. The third can fill Flex. If you move one of your starting halves into Flex too soon, you may have a gap only another half can fill.",
    tip: "HOK is the hooker spot. Earlier rounds use a third edge forward instead. A player with two positions can fill either spot, once per team.",
    question: "Can I pick an extra back instead of a third half?",
    answer: "Yes. Fullbacks and wings, centres, halves, hookers, edge forwards and middles can all play Flex. Use a different player from the other twelve.",
  },
  nfl: {
    name: "American Football",
    title: "American Football fantasy cards",
    description: "Choose a seven-player American Football fantasy lineup. Plan your Flex pick, understand kickoff locks and see how receptions earn points.",
    intro: "One quarterback leads a seven-player team. Plan around each player’s kickoff, especially when your receivers play on different days.",
    shape: ["1 quarterback", "2 running backs", "2 wide receivers", "1 tight end", "1 Flex"],
    count: 7, cap: "4.4 million",
    player: { name: "Josh Allen", team: "BUF", position: "QB", verifiedJerseyNumber: 17 },
    play: "Leave the later kickoff in Flex",
    example: "If you have three wide receivers, play the two who start early in WR. Keeping a later starter in Flex lets you switch to an eligible running back, wide receiver or tight end whose game hasn’t started.",
    tip: "Check the round deadline before you enter. In rolling rounds, entered teams can change unlocked players. A missing kickoff time can mean an earlier lock. Follow the times shown in Play.",
    question: "Can I put a second quarterback in Flex?",
    answer: "No. A quarterback fills QB only. In full PPR scoring, a catch earns one base point, so a pass-catching back can be a useful Flex option.",
  },
} as const satisfies Record<CustomerSport, object>;

export function guideLinks(sport: CustomerSport) {
  return {
    signup: "/app/signup?sport=" + sport,
    login: "/app/login?next=" + encodeURIComponent("/fantasy/play?sport=" + sport),
    rules: "/how-to-play?sport=" + sport,
  };
}
