const {expect} = require('@playwright/test');
// Wait for readiness, never for expected geometry: stable wrong layouts still fail.
async function stableLayout(root, selectors, {bottom = false} = {}) {
  let previous = '', snapshot;
  await expect.poll(async () => {
    snapshot = await root.evaluate((host, {selectors, bottom}) => {
      if (!host.isConnected) return null;
      const scope = host.shadowRoot || host, boxes = {};
      if (bottom) scrollTo(0, document.documentElement.scrollHeight);
      for (const [name, selector] of Object.entries(selectors)) {
        const el = scope.querySelector(selector);
        if (!el?.isConnected) return null;
        const rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        boxes[name] = rect.toJSON();
      }
      const height = document.documentElement.scrollHeight;
      if (bottom && Math.abs(scrollY - Math.max(0, height - innerHeight)) > 1) return null;
      return {boxes, height, scrollY};
    }, {selectors, bottom});
    const next = snapshot ? JSON.stringify(snapshot) : '';
    const stable = !!next && next === previous;
    previous = next;
    return stable;
  }, {message:'connected nonzero layout is stable', intervals:[100], timeout:10000}).toBe(true);
  return snapshot.boxes;
}
module.exports = {stableLayout};
