import { z } from "zod";

const email = z.email("Enter a valid email address").trim();

export const PASSWORD_RULES = [
  { label: "8+ characters", test: (pw: string) => pw.length >= 8 },
  { label: "Upper case", test: (pw: string) => /[A-Z]/.test(pw) },
  { label: "Lower case", test: (pw: string) => /[a-z]/.test(pw) },
  { label: "Number", test: (pw: string) => /\d/.test(pw) },
  { label: "Symbol", test: (pw: string) => /[^A-Za-z0-9]/.test(pw) },
] as const;

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password").max(128),
});

const newPassword = z
  .string()
  .max(128)
  .refine((pw) => PASSWORD_RULES.every((r) => r.test(pw)), {
    message: "Use 8+ characters with upper and lower case, a number and a symbol",
  });

export const registerSchema = z.object({ email, password: newPassword });

export const changePasswordSchema = z
  .object({
    current: z.string().min(1, "Enter your current password").max(128),
    next: newPassword,
    confirm: z.string(),
  })
  .refine((v) => v.next === v.confirm, {
    path: ["confirm"],
    message: "Passwords don't match",
  })
  .refine((v) => v.next !== v.current, {
    path: ["next"],
    message: "Pick a password you haven't used here",
  });
export type ChangePasswordForm = z.infer<typeof changePasswordSchema>;

export const setPasswordSchema = z
  .object({ current: z.literal(""), next: newPassword, confirm: z.string() })
  .refine((v) => v.next === v.confirm, { path: ["confirm"], message: "Passwords don't match" });

export const codeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "Enter the 6-digit code from the email");

export const forgotSchema = z.object({ email });
export type ForgotForm = z.infer<typeof forgotSchema>;

export const resetSchema = z
  .object({ code: codeSchema, next: newPassword, confirm: z.string() })
  .refine((v) => v.next === v.confirm, { path: ["confirm"], message: "Passwords don't match" });
export type ResetForm = z.infer<typeof resetSchema>;

export type Credentials = z.infer<typeof loginSchema>;

export const usernameSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_.]{3,32}$/, "Use 3 to 32 letters, numbers, underscores, or dots"),
});
export type UsernameForm = z.infer<typeof usernameSchema>;
