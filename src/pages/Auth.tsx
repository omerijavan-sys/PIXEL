import { useState, useEffect } from "react";
import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { oauthReturnPath } from "@/lib/oauth-return-path";
import { lovable } from "@/integrations/lovable";
import { Capacitor } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Logo } from "@/components/Logo";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Shield, KeyRound, Phone, Mail, ArrowLeft, Eye, EyeOff } from "lucide-react";

const Auth = () => {
  const [isLogin, setIsLogin] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [signupMethod, setSignupMethod] = useState<"email" | "phone">("email");
  const [loginIdentifier, setLoginIdentifier] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rawNext = searchParams.get("next");
  const nextPath = rawNext ? oauthReturnPath(rawNext) : "/home";
  const nextUrl = new URL(nextPath, window.location.origin).href;
  const { user } = useAuth();

  // OTP verification state
  const [showOtpScreen, setShowOtpScreen] = useState(false);
  const [otpValue, setOtpValue] = useState("");
  const [otpTarget, setOtpTarget] = useState(""); // email or phone used for signup
  const [otpType, setOtpType] = useState<"email" | "phone">("email");

  useEffect(() => {
    if (user) navigate(nextPath);
  }, [user, navigate]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (isLogin) {
        if (!loginIdentifier.includes("@") && !loginIdentifier.startsWith("+")) {
          throw new Error("Please use your email address or phone number to sign in.");
        }
        if (loginIdentifier.startsWith("+")) {
          const { error } = await supabase.auth.signInWithPassword({ phone: loginIdentifier, password });
          if (error) throw error;
        } else {
          const { error } = await supabase.auth.signInWithPassword({ email: loginIdentifier, password });
          if (error) throw error;
        }
        toast.success("Welcome back!");
        navigate(nextPath);
      } else {
        if (signupMethod === "phone") {
          if (!phone.startsWith("+")) {
            throw new Error("Phone number must start with country code (e.g. +1234567890)");
          }
          const { data, error } = await supabase.auth.signUp({
            phone,
            password,
            options: {
              data: { username, full_name: fullName },
            },
          });
          if (error) throw error;
          // Show OTP screen for phone verification
          setOtpTarget(phone);
          setOtpType("phone");
          setShowOtpScreen(true);
          toast.success("Verification code sent to your phone!");
        } else {
          const { data, error } = await supabase.auth.signUp({
            email,
            password,
            options: {
              emailRedirectTo: nextUrl,
              data: { username, full_name: fullName },
            },
          });
          if (error) throw error;
          // Show OTP screen for email verification
          setOtpTarget(email);
          setOtpType("email");
          setShowOtpScreen(true);
          toast.success("Verification code sent to your email!");
        }
      }
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (otpValue.length !== 6) {
      toast.error("Please enter the full 6-digit code");
      return;
    }
    setLoading(true);
    try {
      const verifyPayload = otpType === "phone"
        ? { phone: otpTarget, token: otpValue, type: "sms" as const }
        : { email: otpTarget, token: otpValue, type: "email" as const };

      const { error } = await supabase.auth.verifyOtp(verifyPayload);
      if (error) throw error;
      toast.success("Account verified! Welcome to PIXEL!");
      navigate(nextPath);
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    setLoading(true);
    try {
      if (otpType === "phone") {
        const { error } = await supabase.auth.resend({ type: "sms", phone: otpTarget });
        if (error) throw error;
      } else {
        const { error } = await supabase.auth.resend({ type: "signup", email: otpTarget });
        if (error) throw error;
      }
      toast.success("Verification code resent!");
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (Capacitor.isNativePlatform()) {
      // Google refuses OAuth inside embedded WebViews (disallowed_useragent), so the
      // in-app button cannot complete the flow until a system-browser handoff exists.
      toast.info("Google blocks sign-in inside apps. Use email here, or sign in with Google on the PIXEL website.");
      return;
    }
    setLoading(true);
    try {
      const result = await lovable.auth.signInWithOAuth("google", {
        redirect_uri: `${window.location.origin}${nextPath}`,
      });
      if (result.redirected) return;
      if (result.error) throw result.error;
      navigate(nextPath, { replace: true });
    } catch (error) {
      console.error("[auth] Google sign-in failed", error);
      toast.error(error instanceof Error && error.message ? error.message : "Google sign-in failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleAppleSignIn = async () => {
    setLoading(true);
    try {
      const result = await lovable.auth.signInWithOAuth("apple", {
        redirect_uri: `${window.location.origin}${nextPath}`,
      });
      if (result.redirected) return;
      if (result.error) throw result.error;
      navigate(nextPath, { replace: true });
    } catch (error) {
      console.error("[auth] Apple sign-in failed", error);
      toast.error(error instanceof Error && error.message ? error.message : "Apple sign-in failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleGuestLogin = () => {
    sessionStorage.setItem("guest_mode", "true");
    toast.success("Welcome, Guest! You can browse posts and videos.");
    navigate(nextPath);
  };


  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) { toast.error("Enter your email"); return; }
    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) throw error;
      toast.success("Password reset link sent to your email!");
      setShowForgotPassword(false);
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  };

  // OTP Verification Screen
  if (showOtpScreen) {
    return (
      <div className="min-h-screen flex items-center justify-center relative z-10 p-4">
        <Card className="w-full max-w-md shadow-elevated bg-black/70 backdrop-blur-xl border border-white/10">
          <CardHeader className="space-y-4 text-center">
            <div className="flex justify-center"><Logo /></div>
            <CardTitle>Verify Your Account</CardTitle>
            <CardDescription>
              Enter the 6-digit code sent to{" "}
              <span className="font-semibold text-primary">{otpTarget}</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex justify-center">
              <InputOTP maxLength={6} value={otpValue} onChange={setOtpValue}>
                <InputOTPGroup>
                  <InputOTPSlot index={0} />
                  <InputOTPSlot index={1} />
                  <InputOTPSlot index={2} />
                  <InputOTPSlot index={3} />
                  <InputOTPSlot index={4} />
                  <InputOTPSlot index={5} />
                </InputOTPGroup>
              </InputOTP>
            </div>
            <Button
              onClick={handleVerifyOtp}
              className="w-full bg-gradient-to-r from-primary via-accent to-[hsl(25,95%,53%)] hover:opacity-90"
              disabled={loading || otpValue.length !== 6}
            >
              {loading ? "Verifying..." : "Verify Account"}
            </Button>
            <div className="flex items-center justify-between text-sm">
              <button
                type="button"
                onClick={() => { setShowOtpScreen(false); setOtpValue(""); }}
                className="text-muted-foreground hover:text-primary flex items-center gap-1"
              >
                <ArrowLeft className="h-3 w-3" /> Back
              </button>
              <button
                type="button"
                onClick={handleResendOtp}
                className="text-primary hover:underline"
                disabled={loading}
              >
                Resend Code
              </button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (showForgotPassword) {
    return (
      <div className="min-h-screen flex items-center justify-center relative z-10 p-4">
        <Card className="w-full max-w-md shadow-elevated bg-black/70 backdrop-blur-xl border border-white/10">
          <CardHeader className="space-y-4 text-center">
            <div className="flex justify-center"><Logo /></div>
            <CardTitle>Forgot Password</CardTitle>
            <CardDescription>Enter your email to receive a reset link</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="reset-email">Email</Label>
                <Input id="reset-email" type="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
              <Button type="submit" className="w-full bg-gradient-to-r from-primary via-accent to-[hsl(25,95%,53%)]" disabled={loading}>
                {loading ? "Sending..." : "Send Reset Link"}
              </Button>
            </form>
            <div className="mt-4 text-center">
              <button type="button" onClick={() => setShowForgotPassword(false)} className="text-primary hover:underline text-sm">
                Back to login
              </button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center relative z-10 p-4">
      <Card className="w-full max-w-md shadow-elevated bg-black/70 backdrop-blur-xl border border-white/10">
        <CardHeader className="space-y-4 text-center">
          <div className="flex justify-center"><Logo /></div>
          <CardTitle className="text-2xl">{isLogin ? "Welcome back" : "Create an account"}</CardTitle>
          <CardDescription>{isLogin ? "Sign in to continue to PIXEL" : "Sign up to start sharing your moments"}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleAuth} className="space-y-4">
            {!isLogin && (
              <>
                {/* Signup method toggle */}
                <div className="flex gap-2 mb-2">
                  <Button
                    type="button"
                    variant={signupMethod === "email" ? "default" : "outline"}
                    size="sm"
                    className="flex-1 gap-2"
                    onClick={() => setSignupMethod("email")}
                  >
                    <Mail className="h-4 w-4" /> Email
                  </Button>
                  <Button
                    type="button"
                    variant={signupMethod === "phone" ? "default" : "outline"}
                    size="sm"
                    className="flex-1 gap-2"
                    onClick={() => setSignupMethod("phone")}
                  >
                    <Phone className="h-4 w-4" /> Phone
                  </Button>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="username">Username</Label>
                  <Input id="username" type="text" placeholder="@username" value={username} onChange={(e) => setUsername(e.target.value)} required minLength={3} maxLength={30} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="fullName">Full Name</Label>
                  <Input id="fullName" type="text" placeholder="John Doe" value={fullName} onChange={(e) => setFullName(e.target.value)} />
                </div>
              </>
            )}
            <div className="space-y-2">
              {isLogin ? (
                <>
                  <Label htmlFor="login-id">Email or Phone</Label>
                  <Input id="login-id" type="text" placeholder="Email or +1234567890" value={loginIdentifier} onChange={(e) => setLoginIdentifier(e.target.value)} required />
                </>
              ) : signupMethod === "email" ? (
                <>
                  <Label htmlFor="email">Email</Label>
                  <Input id="email" type="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
                </>
              ) : (
                <>
                  <Label htmlFor="phone">Phone Number</Label>
                  <Input id="phone" type="tel" placeholder="+1234567890" value={phone} onChange={(e) => setPhone(e.target.value)} required />
                </>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Input id="password" type={showPassword ? "text" : "password"} placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} className="pr-10" />
                <button type="button" onClick={() => setShowPassword((s) => !s)} aria-label={showPassword ? "Hide password" : "Show password"} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground">
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            {isLogin && (
              <div className="text-right">
                <button type="button" onClick={() => setShowForgotPassword(true)} className="text-sm text-primary hover:underline inline-flex items-center gap-1">
                  <KeyRound className="h-3 w-3" />
                  Forgot password?
                </button>
              </div>
            )}
            <Button type="submit" className="w-full bg-gradient-to-r from-primary via-accent to-[hsl(25,95%,53%)] hover:opacity-90 transition-opacity" disabled={loading}>
              {loading ? "Please wait..." : isLogin ? "Sign In" : "Sign Up"}
            </Button>
          </form>

          <div className="relative my-5">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-white/10" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-transparent px-2 text-muted-foreground">or</span>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            className="w-full gap-2 bg-white/5 backdrop-blur-md border-white/15 hover:bg-white/10"
            onClick={handleGoogleSignIn}
            disabled={loading}
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.65l-3.57-2.77c-.99.66-2.26 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.05H2.18a11 11 0 0 0 0 9.9l3.66-2.84z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.05l3.66 2.84C6.71 7.3 9.14 5.38 12 5.38z" />
            </svg>
            Continue with Google
          </Button>

          {!Capacitor.isNativePlatform() && <>
          <Button
            type="button"
            variant="outline"
            className="mt-3 w-full gap-2 bg-white/5 backdrop-blur-md border-white/15 hover:bg-white/10"
            onClick={handleAppleSignIn}
            disabled={loading}
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.54 1.37-1.22 2.46-2.53 3.53l.003.01zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
            </svg>
            Continue with Apple
          </Button>
          </>}

          <div className="mt-4 text-center text-sm">
            <button type="button" onClick={() => setIsLogin(!isLogin)} className="text-primary hover:underline">
              {isLogin ? "Don't have an account? Sign up" : "Already have an account? Sign in"}
            </button>
          </div>
          {isLogin && (
            <div className="mt-3 text-center">
              <button
                type="button"
                onClick={handleGuestLogin}
                className="text-sm text-muted-foreground hover:text-primary transition-colors underline"
              >
                Continue as Guest
              </button>
            </div>
          )}
          <p className="mt-4 text-center text-xs text-muted-foreground">
            Sponsored by <span className="font-semibold">JAVA PRIME</span> & <span className="font-semibold">JP7 ULTRA</span>
          </p>
        </CardContent>
      </Card>
    </div>
  );
};

export default Auth;
