import { DarkTheme, NavigationContainer, type Theme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";

import { useSyncMe } from "../api/auth";
import { useAuth } from "../api/session";
import { usePushRegistration } from "../notifications/usePush";
import { LoginScreen, RegisterScreen } from "../screens/auth/CredentialsScreen";
import { ForgotPasswordScreen } from "../screens/auth/ForgotPasswordScreen";
import { ResetPasswordScreen } from "../screens/auth/ResetPasswordScreen";
import { UsernameScreen } from "../screens/auth/UsernameScreen";
import { WelcomeScreen } from "../screens/auth/WelcomeScreen";
import { ChatScreen } from "../screens/ChatScreen";
import { FriendsScreen } from "../screens/FriendsScreen";
import { MainScreen } from "../screens/MainScreen";
import { NotificationsScreen } from "../screens/NotificationsScreen";
import { YouScreen } from "../screens/YouScreen";
import { colors } from "../theme";
import type { RootParams } from "./types";

const Stack = createNativeStackNavigator<RootParams>();

const theme: Theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.brand,
    background: colors.ink,
    card: colors.background,
    text: colors.text,
    border: colors.line,
  },
};

export function RootNavigator() {
  const loggedIn = useAuth((s) => s.user !== null);
  const hasUsername = useAuth((s) => s.user !== null && s.user.username !== null);
  useSyncMe();
  usePushRegistration();
  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator screenOptions={{ headerShown: false, animation: "slide_from_right" }}>
        {!loggedIn ? (
          <>
            <Stack.Screen name="Welcome" component={WelcomeScreen} />
            <Stack.Screen name="Login" component={LoginScreen} />
            <Stack.Screen name="Register" component={RegisterScreen} />
            <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
            <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
          </>
        ) : !hasUsername ? (
          <Stack.Screen name="Username" component={UsernameScreen} />
        ) : (
          <>
            <Stack.Screen name="Main" component={MainScreen} />
            <Stack.Screen name="Chat" component={ChatScreen} />
            <Stack.Screen
              name="Friends"
              component={FriendsScreen}
              getId={({ params }) => params.tab}
            />
            <Stack.Screen name="Notifications" component={NotificationsScreen} />
            <Stack.Screen
              name="You"
              component={YouScreen}
              options={{ animation: "slide_from_bottom" }}
            />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
