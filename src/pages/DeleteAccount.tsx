import { Link } from "react-router-dom";
import { AccountData } from "@/components/AccountData";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import Legal from "@/pages/Legal";

export default function DeleteAccount() {
  const { user, loading } = useAuth();
  return (
    <Legal path="/delete-account">
      {!loading && (
        <div className="mt-6 max-w-sm">
          {user ? <AccountData /> : <Button asChild><Link to="/auth?next=/delete-account">Sign in to delete your account</Link></Button>}
        </div>
      )}
    </Legal>
  );
}
