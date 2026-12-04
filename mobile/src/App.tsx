import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StatusBar } from "expo-status-bar";

import { useAuth } from "./api/auth";
import { HomeScreen } from "./screens/HomeScreen";
import { LoginScreen } from "./screens/LoginScreen";
import { UsernameScreen } from "./screens/UsernameScreen";

const queryClient = new QueryClient();

function Screen() {
  const loggedIn = useAuth((s) => s.refreshToken !== null);
  const hasUsername = useAuth((s) => !!s.user?.username);
  if (!loggedIn) return <LoginScreen />;
  if (!hasUsername) return <UsernameScreen />;
  return <HomeScreen />;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Screen />
      <StatusBar style="light" />
    </QueryClientProvider>
  );
}
