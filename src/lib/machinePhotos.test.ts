import { describe, expect, it } from "vitest";
import { isPurchasePhoto, ownsFile, pathsByBucket, photoBucket, photoKey } from "./machinePhotos";

describe("machinePhotos", () => {
  it("treats rows without a bucket as machine photos", () => {
    expect(photoBucket({ file_path: "a.jpg" })).toBe("machine-photos");
    expect(ownsFile({ file_path: "a.jpg", bucket: null })).toBe(true);
    expect(isPurchasePhoto({ file_path: "a.jpg" })).toBe(false);
  });

  it("keeps purchase photo files when removed from the machine", () => {
    const p = { file_path: "purchases/x/1.jpg", bucket: "part-photos", purchase_id: "p1" };
    expect(isPurchasePhoto(p)).toBe(true);
    expect(ownsFile(p)).toBe(false);
  });

  it("groups paths by bucket without duplicates", () => {
    const m = pathsByBucket([
      { file_path: "m1/a.jpg" },
      { file_path: "purchases/x/1.jpg", bucket: "part-photos" },
      { file_path: "purchases/x/1.jpg", bucket: "part-photos" },
      { file_path: "m1/b.jpg", bucket: "machine-photos" },
    ]);
    expect(m.get("machine-photos")).toEqual(["m1/a.jpg", "m1/b.jpg"]);
    expect(m.get("part-photos")).toEqual(["purchases/x/1.jpg"]);
  });

  it("keys the same path in different buckets apart", () => {
    expect(photoKey({ file_path: "a.jpg" })).not.toBe(photoKey({ file_path: "a.jpg", bucket: "part-photos" }));
  });
});
