(async () => {
  const origin = "https://docked.com.au";
  if (location.origin !== origin) throw Error("Open your signed-in Docked tab first.");
  const deployment = "dpl_4xA183x5TeKCATZteehTA3g5fXuG";
  const options = { credentials: "same-origin", cache: "no-store", redirect: "error", headers: { "x-deployment-id": deployment } };
  const history = async () => {
    const response = await fetch("/api/locker-room?channel=main", options);
    if (!response.ok) throw Error("Main Lounge returned " + response.status);
    return { data: await response.json(), request: response.headers.get("x-vercel-id") };
  };
  const initial = await history();
  const known = new Set(initial.data.messages.map(message => message.id));
  let otherCardAlreadyVisible = initial.data.messages.some(message => message.card && !message.announcement && message.profileId !== initial.data.viewer);
  console.log("DOCKED_READER_HISTORY", {otherCardAlreadyVisible, request: initial.request});
  const until = Date.now() + 180000;
  while (Date.now() < until) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.min(55000, until - Date.now()));
    try {
      const stream = await fetch("/api/locker-room/events?channel=main", {...options, signal: controller.signal});
      if (!stream.ok || !stream.headers.get("content-type")?.includes("text/event-stream")) throw Error("Member event stream returned " + stream.status);
      const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        let end;
        while ((end = buffer.indexOf("\n\n")) !== -1) {
          const event = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          if (event.trim() === "data: ready") console.log("DOCKED_READER_CONNECTED", stream.headers.get("x-vercel-id"));
          if (event.trim() !== "data: changed") continue;
          const update = await history();
          if (update.data.messages.some(message => !known.has(message.id) && message.card && !message.announcement && message.profileId !== update.data.viewer)) {
            console.log("DOCKED_READER_RECEIVED", {liveCardFromAnotherMember: true, streamRequest: stream.headers.get("x-vercel-id"), historyRequest: update.request});
            return;
          }
        }
      }
    } finally { clearTimeout(timeout); controller.abort(); }
    await new Promise(resolve => setTimeout(resolve, 3000));
  }
  console.log("DOCKED_READER_FINISHED without observing a new shared card");
})().catch(error => console.log("DOCKED_READER_STOP", error.message));
