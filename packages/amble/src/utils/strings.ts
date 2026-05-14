export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 40);
}

export function getBaseName(featureName: string): string {
  const parts = featureName.split("-");
  return parts[parts.length - 1] ?? featureName;
}
