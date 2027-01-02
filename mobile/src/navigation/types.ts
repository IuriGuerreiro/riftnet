/* eslint-disable @typescript-eslint/consistent-type-definitions, @typescript-eslint/no-namespace, @typescript-eslint/no-empty-object-type */
export type RootParams = {
  Welcome: undefined;
  Login: undefined;
  Register: undefined;
  ForgotPassword: undefined;
  ResetPassword: { email: string };
  Username: undefined;
  Main: undefined;
  Chat: { kind: "dm" | "group" | "channel"; id: string };
  Friends: { tab: "friends" | "requests" };
  You: undefined;
  Notifications: undefined;
};

declare global {
  namespace ReactNavigation {
    interface RootParamList extends RootParams {}
  }
}
