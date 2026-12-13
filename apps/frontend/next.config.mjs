/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    // Resizing is done by the backend asset proxy, not Vercel (no quota cost).
    loader: "custom",
    loaderFile: "./lib/image-loader.ts",
  },
};

export default nextConfig;
