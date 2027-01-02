import type { DataBrowsePage, DataBrowseQuery, DataExport, DataTable } from '@/domain';

/**
 * The system administrators' read-only data screen (owner 2027-01-02). Reads only: there is no write
 * method. Each call writes one audit row on the server (the table, the filter keys and the row count).
 */
export interface DataBrowserRepository {
  /**
   * POST /rpc/data_browse — one page (25 rows) of a table. Audited as `data.browsed`.
   * @throws ForbiddenError without data.browse; ValidationError for a bad table or filter.
   */
  browse(table: DataTable, query: DataBrowseQuery, page: number): Promise<DataBrowsePage>;

  /**
   * POST /rpc/data_browse_export — up to 5000 rows for the CSV. Audited as `data.exported`, flagged
   * when minors' rows are in it.
   * @throws ConflictError (`dataBrowserDb.errors.minorsConfirm`) when minors' rows are in it and
   *   `confirmMinors` is false; ForbiddenError without data.browse.
   */
  exportRows(
    table: DataTable,
    query: DataBrowseQuery,
    options: { confirmMinors: boolean },
  ): Promise<DataExport>;
}
