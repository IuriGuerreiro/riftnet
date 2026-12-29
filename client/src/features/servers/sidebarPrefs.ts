function read(key: string) {
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch {
    return;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    return;
  }
}

export function sidebarPrefs(user: string | undefined, server: string) {
  const key = `riftnet.sidebar.${user}.${server}`;
  return {
    lastChannel: () => (user ? read(key) : undefined),
    remember: (id: string) => {
      if (user) write(key, id);
    },
    collapsed: () =>
      new Set(
        read(key + ".collapsed")
          ?.split(",")
          .filter(Boolean),
      ),
    saveCollapsed: (ids: Set<string>) => {
      if (user) write(key + ".collapsed", [...ids].join(","));
    },
  };
}
