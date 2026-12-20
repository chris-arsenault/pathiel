function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function isInPathStudyRoute(pathname: string, search: string): boolean {
  if (!new URLSearchParams(search).has("path")) {
    return false;
  }
  return (
    pathname.startsWith("/knowledge/") ||
    pathname.startsWith("/widgets/") ||
    pathname.startsWith("/assessments/attempt/")
  );
}

/**
 * Determines which top-level workspace rail destination is active for the current URL.
 * When a learner opens a topic, lesson, widget, or assessment attempt from a learning path
 * (`?path=<pathId>`), the Learning paths tab stays active instead of shunting to Knowledge.
 */
export function isWorkspaceNavActive(to: string, pathname: string, search: string): boolean {
  if (to === "/") {
    return pathname === "/";
  }
  const inPathStudy = isInPathStudyRoute(pathname, search);
  if (to === "/paths") {
    return matchesPrefix(pathname, "/paths") || inPathStudy;
  }
  if (to === "/knowledge") {
    return (
      !inPathStudy && (matchesPrefix(pathname, "/knowledge") || pathname.startsWith("/widgets/"))
    );
  }
  if (to === "/assessments") {
    return !inPathStudy && matchesPrefix(pathname, "/assessments");
  }
  return matchesPrefix(pathname, to);
}
