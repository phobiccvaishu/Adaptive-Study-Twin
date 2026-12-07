import { useState } from 'react';
import { AuthContext } from './useAuth';

/**
 * Local profile only: the app works without an account. The profile (just a
 * display name and course) is stored on this device.
 */
const KEY = 'studyTwinProfile';
const DEFAULT_PROFILE = { name: 'Student', course: '' };

function loadProfile() {
  try {
    return { ...DEFAULT_PROFILE, ...(JSON.parse(localStorage.getItem(KEY)) || {}) };
  } catch {
    return DEFAULT_PROFILE;
  }
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(loadProfile);

  const saveProfile = (patch) => {
    const next = { ...user, ...patch };
    setUser(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
    return { success: true };
  };

  // Kept for the existing Login/Signup screens: they now just set the local profile.
  const login = async (email) => saveProfile(email ? { email } : {});
  const register = async (name, email, _password, course) => saveProfile({ name: name || 'Student', email, course });
  const logout = () => {};

  return (
    <AuthContext.Provider value={{ user, login, register, logout, saveProfile, loading: false, isLocal: true }}>
      {children}
    </AuthContext.Provider>
  );
};
