import { useEffect } from "react";

import { useActivity } from "../../stores/activity";
import { useConnection } from "../../stores/connection";
import { useFriends } from "../../stores/friends";

export function useFriendActivityWatch() {
  const ws = useConnection((s) => s.ws);
  const friendIds = useFriends((s) =>
    s.list.friends
      .map((f) => f.user.id)
      .sort()
      .join(","),
  );
  useEffect(() => {
    if (!ws) {
      useActivity.getState().clear();
      return;
    }
    return useActivity.getState().watch(ws, friendIds ? friendIds.split(",") : []);
  }, [ws, friendIds]);
}
