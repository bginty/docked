// Runs in the isolated browser with real IndexedDB and no push-service connection.
window.simulateOfferDelivery = async function (source, payload) {
  const notices = [];
  const handlers = new Map();
  const worker = {
    addEventListener: (name, listener) => handlers.set(name, listener),
    registration: { showNotification: (title, options) => notices.push({ title, data: options.data }) },
  };
  new Function("self", source)(worker);
  for (let attempt = 0; attempt < 2; attempt++) {
    await new Promise((resolve, reject) => handlers.get("push")({
      data: { json: () => payload },
      waitUntil: (promise) => promise.then(resolve, reject),
    }));
  }
  return notices;
};
