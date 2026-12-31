/** True once this page started its own sign-out: losing the session is then no news. */
let leaving = false;
export const markSigningOut = () => { leaving = true; };
export const isSigningOut = () => leaving;
