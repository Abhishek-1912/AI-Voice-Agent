/** Shown wherever test results appear, so nobody takes them for real ones. */
export function TestMode({ what = 'No phone rings and nothing is charged. Every result here is made up, and none of it counts as a real call.' }: { what?: string }) {
  return (
    <p className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
      <strong>TEST MODE.</strong> {what}
    </p>
  )
}
