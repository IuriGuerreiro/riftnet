/* eslint-disable @typescript-eslint/consistent-type-definitions, @typescript-eslint/no-namespace, @typescript-eslint/no-empty-object-type */
export type RootParams = {
  Main: undefined;
  Chat: { kind: "dm" | "group" | "channel"; id: string };
  Friends: { tab: "friends" | "requests" };
  You: undefined;
};

declare global {
  namespace ReactNavigation {
    interface RootParamList extends RootParams {}
  }
}
