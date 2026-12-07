// Names are compared without case and surrounding space.
export const foldName = (name: string) => name.replace(/\s+/g, " ").trim().toLocaleLowerCase();
