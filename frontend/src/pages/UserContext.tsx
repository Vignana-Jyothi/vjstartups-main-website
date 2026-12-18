import { createContext, useContext, useState, ReactNode, useEffect, useRef } from "react";
import { checkCampusSession, signInFromCampusSession } from "@/lib/campusSso";
import { toast } from "@/hooks/use-toast";

interface User {
  id?: string;
  name: string;
  email: string;
  picture: string;
  role?: string;
  sessionToken?: string;
  adminToken?: string;
  /** Signed in through (or shared with) the campus session, so campus logout applies here. */
  campus?: boolean;
}

interface UserContextType {
  user: User | null;
  setUser: (user: User | null | ((current: User | null) => User | null)) => void;
}

const UserContext = createContext<UserContextType | undefined>(undefined);

// College accounts always go through the campus session; other accounts only when the auth
// server accepted them (campus flag). Accounts outside both keep this site's own sign-in.
const followsCampus = (user: User | null) =>
  !!user && (!!user.campus || user.email.toLowerCase().endsWith("@vnrvjiet.in"));

// Checking on every tab switch would be wasteful; once every 15 seconds is plenty.
const RECHECK_MS = 15_000;

export const UserProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(() => {
    // load user from localStorage on app start
    try {
      const storedUser = localStorage.getItem("user");
      return storedUser ? JSON.parse(storedUser) : null;
    } catch {
      localStorage.removeItem("user");
      return null;
    }
  });
  const userRef = useRef(user);
  userRef.current = user;

  useEffect(() => {
    if (user) {
      localStorage.setItem("user", JSON.stringify(user));
    } else {
      localStorage.removeItem("user");
    }
  }, [user]);

  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null);
      toast({
        title: "Session expired",
        description: "Please sign in again to continue.",
        variant: "destructive",
      });
    };
    window.addEventListener("vj:unauthorized", onUnauthorized);
    return () => window.removeEventListener("vj:unauthorized", onUnauthorized);
  }, []);

  // Keep this site in step with the campus session (see lib/campusSso):
  // - signed out here but signed in to campus: sign in from the campus session;
  // - signed in here with a campus-linked account, but campus says logged out (or a different
  //   account): sign out here too.
  // Runs on load and whenever the user comes back to the tab.
  useEffect(() => {
    let active = true;
    let running = false;
    let lastCheck = 0;

    const sync = async () => {
      if (running || Date.now() - lastCheck < RECHECK_MS) return;
      running = true;
      lastCheck = Date.now();
      try {
        const campus = await checkCampusSession();
        if (!active || campus.status === "unknown") return;

        const current = userRef.current;
        if (current && followsCampus(current)) {
          const sameAccount = campus.status === "in" && campus.email === current.email.toLowerCase();
          if (sameAccount) return;
          setUser(null);
        } else if (current) {
          return; // this site's own sign-in, not tied to campus
        }

        if (campus.status === "in") {
          const campusUser = await signInFromCampusSession<User>();
          if (active && campusUser) setUser((now) => now ?? { ...campusUser, campus: true });
        }
      } finally {
        running = false;
      }
    };

    void sync();
    const onFocus = () => void sync();
    const onVisible = () => {
      if (document.visibilityState === "visible") void sync();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return (
    <UserContext.Provider value={{ user, setUser }}>
      {children}
    </UserContext.Provider>
  );
};

export const useUser = () => {
  const context = useContext(UserContext);
  if (!context) throw new Error("useUser must be used within UserProvider");
  return context;
};
