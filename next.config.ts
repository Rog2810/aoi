import type { NextConfig } from "next";

const config: NextConfig = {
  // Different for every build, so the offline cache can tell versions apart (see PwaRegister and public/sw.js).
  env: { NEXT_PUBLIC_BUILD: Date.now().toString(36) },
};

export default config;
