// Webpack loader: the fix from facebook/react#36134 for the React that Next.js
// bundles (#4460).
//
// The App Router renders with next/dist/compiled/react-dom, not with the
// react-dom in package.json. In the build that Next 15.5 ships, a promise that
// resolves WHILE React is rendering, after a part of the tree already suspended
// on it, is forgotten: the lane is marked suspended and nothing wakes it up
// again. The server payload of a router.refresh() or a <Link> navigation is
// read during render, so now and then the new screen arrived and was never
// shown until something else re-rendered the page.
//
// Next has the fix from 16.3 on and did not port it to 15. The change is one
// assignment, so it is applied to the bundle here instead of to node_modules:
// the Docker image installs with --ignore-scripts and would skip a postinstall.
//
// It fails closed. When a Next upgrade changes the code, the build stops here:
// if the new bundle records the ping itself, delete this loader and its rule in
// next.config.js; e2e/react-lost-ping.spec.ts then tests the bundle as it is.

// Production: `0 === (executionContext & 2) && prepareFreshStack(root, 0)`;
// development: `(executionContext & RenderContext) === NoContext && …`.
const LOST_PING = /\?\s*((?:0 === \(executionContext & 2\))|(?:\(executionContext & RenderContext\) === NoContext))\s*&&\s*prepareFreshStack\(root, 0\)\s*:\s*\(workInProgressRootPingedLanes \|= pingedLanes\)/g;

function patchReactDomClient(source) {
  const hits = source.match(LOST_PING) || [];
  if (hits.length !== 1) {
    throw new Error('react-dom-ping-loader: the React bundled with Next changed. If it carries facebook/react#36134, remove scripts/react-dom-ping-loader.cjs and its rule in next.config.js.');
  }
  const record = '(workInProgressRootPingedLanes |= pingedLanes)';
  return source.replace(LOST_PING, (_, notRendering) => `? ${notRendering} ? prepareFreshStack(root, 0) : ${record} : ${record}`);
}

module.exports = function reactDomPingLoader(source) {
  return patchReactDomClient(source);
};
module.exports.patchReactDomClient = patchReactDomClient;
