/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,

  // The site moved from tajar.fun to tajar.org (November 2026). Anyone
  // arriving at either old address is sent permanently to the same page
  // on tajar.org. Page visits get ?moved=1 added, which makes pages/_app.js
  // show a one-time "we've moved" notice. API requests are sent on without
  // it, so their responses stay clean. tajar.fun expires December 21, 2026,
  // after which these rules simply stop matching anything.
  async redirects() {
    const oldHosts = ['tajar.fun', 'www.tajar.fun'];
    return oldHosts.flatMap((host) => [
      {
        source: '/api/:path*',
        has: [{ type: 'host', value: host }],
        destination: 'https://tajar.org/api/:path*',
        permanent: true,
      },
      {
        source: '/:path*',
        has: [{ type: 'host', value: host }],
        destination: 'https://tajar.org/:path*?moved=1',
        permanent: true,
      },
    ]);
  },
}

module.exports = nextConfig
