import { IN_APP } from "../app/inApp";

/** Hands the person a file: a download on the web; in the app, the phone's own "save or send" sheet. */
export const saveFile = async (name, text, type) => {
  if (IN_APP) {
    const [{ Directory, Encoding, Filesystem }, { Share }] = await Promise.all([import("@capacitor/filesystem"), import("@capacitor/share")]);
    const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
    // Closing the sheet without picking anything is not a failure.
    await Share.share({ files: [uri] }).catch(() => {});
    return;
  }

  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
};
