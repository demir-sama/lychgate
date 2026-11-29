export type Mode = "github" | "site" | "markdown";
export type Preset = { id: string; label: string; mode: Mode; value: string; citeDate?: string };

/** Id of the preset that shows the resurrection count (epitaph R6.2). */
export const LOST_WEB_ID = "lost-web";

export const SAMPLE_MD = `# Reading list

- [dtach](https://github.com/bogner/dtach)
- [HTML 4.01 spec](https://www.w3.org/TR/html4/)
- [kubectl overview (moved)](https://kubernetes.io/docs/user-guide/kubectl-overview/)
- [A page that never existed](https://www.w3.org/this/page/was/never/here)
- [Unregistered domain](https://lychgate-demo-unregistered-domain-example.com/docs)
- [Cloud metadata (refused)](http://169.254.169.254/latest/meta-data/)
`;

export const LOST_WEB_MD = `# The lost web: links the whole world once shared

- [A GeoCities home page](http://www.geocities.com/SiliconValley/Lakes/)
- [Google Reader](https://www.google.com/reader/)
- [Vine](https://vine.co/)
- [Google+](https://plus.google.com/)
- [del.icio.us popular bookmarks](http://del.icio.us/popular/)
- [A Yahoo! Answers thread](https://answers.yahoo.com/question/index?qid=20120601000000AAexample)
- [Internet Explorer 6 downloads](http://www.microsoft.com/windows/ie/ie6/)
- [The original Space Jam site](https://www.spacejam.com/1996/)
- [Wikipedia](https://www.wikipedia.org/)
`;

export const PRESETS: Preset[] = [
  { id: "the-art-of-command-line", label: "the-art-of-command-line", mode: "github", value: "jlevy/the-art-of-command-line" },
  { id: "sindresorhus-awesome", label: "sindresorhus/awesome", mode: "github", value: "sindresorhus/awesome" },
  { id: "a-haunted-reading-list", label: "a haunted reading list", mode: "markdown", value: SAMPLE_MD },
  { id: LOST_WEB_ID, label: "the lost web", mode: "markdown", value: LOST_WEB_MD, citeDate: "2012-06-01" },
];

