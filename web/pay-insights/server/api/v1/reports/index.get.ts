/** Reports the user can view, for the home page. */
export default defineEventHandler(async (event) => {
  const reports = filterViewable(event, await allReports())
  return reports.map(report => ({ id: report.id, title: report.title, description: report.description }))
})
