import { isLocalUrl } from "../src/backend/offlineGuard";

test("local urls pass, cloud urls are blocked", () => {
  for (const u of ["http://localhost:3000/x", "http://127.0.0.1:5173/", "file:///a.bim", "devtools://x", "data:,x"])
    expect(isLocalUrl(u)).toBe(true);
  for (const u of ["https://dev.virtualearth.net/x", "https://api.bentley.com/", "wss://ims.bentley.com"])
    expect(isLocalUrl(u)).toBe(false);
});
