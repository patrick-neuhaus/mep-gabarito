import { useCallback, useEffect, useState } from "react";

const URL_EVENT = "urlchange";

function currentPath(): string {
  return window.location.pathname + window.location.search;
}

export function useUrlRoute() {
  const [path, setPath] = useState<string>(() => currentPath());

  useEffect(() => {
    const sync = () => setPath(currentPath());
    window.addEventListener("popstate", sync);
    window.addEventListener(URL_EVENT, sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener(URL_EVENT, sync);
    };
  }, []);

  const navigate = useCallback((to: string, opts?: { replace?: boolean }) => {
    if (to === currentPath()) return;
    if (opts?.replace === true) window.history.replaceState(null, "", to);
    else window.history.pushState(null, "", to);
    window.dispatchEvent(new Event(URL_EVENT));
  }, []);

  return { path, navigate };
}
