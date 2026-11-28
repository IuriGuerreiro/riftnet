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

export const registerSchema = z.object({
  email,
  password: z
    .string()
    .max(128)
    .refine((pw) => PASSWORD_RULES.every((r) => r.test(pw)), {
      message: "Use 8+ characters with upper and lower case, a number and a symbol",
    }),
});

export type Credentials = z.infer<typeof loginSchema>;

export const usernameSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_.]{3,32}$/, "Use 3 to 32 letters, numbers, underscores, or dots"),
});
export type UsernameForm = z.infer<typeof usernameSchema>;
