import { createContext, useContext, useState, ReactNode, useEffect } from "react";
import { signInFromCampusSession } from "@/lib/campusSso";

interface User {
  id?: string;
  name: string;
  email: string;
  picture: string;
  role?: string;
  sessionToken?: string;
  adminToken?: string;
}

interface UserContextType {
  user: User | null;
  setUser: (user: User | null) => void;
}

const UserContext = createContext<UserContextType | undefined>(undefined);

export const UserProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(() => {
    // load user from localStorage on app start
    const storedUser = localStorage.getItem("user");
    return storedUser ? JSON.parse(storedUser) : null;
  });

  useEffect(() => {
    if (user) {
      localStorage.setItem("user", JSON.stringify(user));
    } else {
      localStorage.removeItem("user");
    }
  }, [user]);

  // Signed out here but maybe signed in to another campus app: pick up that session once per
  // page load (see lib/campusSso). Never replaces a user who signed in meanwhile.
  useEffect(() => {
    if (user) return;
    let active = true;
    signInFromCampusSession<User>().then((campusUser) => {
      if (active && campusUser) setUser((current) => current ?? campusUser);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
