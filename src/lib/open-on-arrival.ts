/** True when the page was opened from the Create sheet with ?new=1, so its create form starts open. */
export const openedForNew = () => new URLSearchParams(window.location.search).get("new") === "1";
