"use client";

// The CSV import's two dialogs (result summary and format guide), moved out of Employees.jsx unchanged.

import { Info, Loader2, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";

const CSV_TEMPLATE = `firstName,lastName,email,password,role,departmentId,employeeId,hireDate,jobTitle,employmentStatus,exemptStatus,employmentType,workLocation,probationEndDate,timeZone
# GUIDE - not imported,required,required,required,employee | supervisor | admin,optional,optional,YYYY-MM-DD,optional,full_time | part_time | contract,exempt | non_exempt,employee_W2 | contractor_1099,onsite | remote | hybrid,YYYY-MM-DD,e.g. America/Los_Angeles
`;

export default function EmployeeImportDialogs({
  showImportDialog, setShowImportDialog, importing, importReport, showInfoDialog, setShowInfoDialog,
}) {
  return (
    <>
        {/* Import Dialog */}
        <Dialog open={showImportDialog} onOpenChange={setShowImportDialog}>
          <DialogContent className="max-w-md dark:border-white/10">
            <div className="h-1 w-full bg-orange-500 -mt-6 mb-4" />
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <UploadCloud className="h-5 w-5 text-orange-500" />
                CSV Import Summary
              </DialogTitle>
            </DialogHeader>
            {importing ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between mb-1 text-sm font-medium">
                  <span>Uploading {importReport.total} employee{importReport.total !== 1 ? "s" : ""}…</span>
                </div>
                <div className="w-full bg-neutral-200 dark:bg-neutral-700 rounded-full h-2">
                  <div className="bg-orange-500 h-2 rounded-full animate-pulse w-full" />
                </div>
                <div className="flex justify-center mt-2">
                  <Loader2 className="h-6 w-6 animate-spin text-orange-500" />
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <p>
                  Processed <strong>{importReport.total}</strong> rows. Successfully created <strong>{importReport.success}</strong>.
                </p>
                {importReport.failed.length > 0 && (
                  <Card className="mt-4">
                    <CardHeader className="pb-1">
                      <CardTitle className="text-red-500 text-sm">Failed Rows: {importReport.failed.length}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <ScrollArea className="max-h-60">
                        <ul className="list-disc pl-5 space-y-1">
                          {importReport.failed.map((f, i) => (
                            <li key={i}>
                              Row {f.row}: {f.reason}
                            </li>
                          ))}
                        </ul>
                      </ScrollArea>
                    </CardContent>
                  </Card>
                )}
              </div>
            )}
            <DialogFooter>
              <Button
                onClick={() => setShowImportDialog(false)}
                disabled={importing}
                className="bg-orange-500 text-white"
              >
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Info Dialog */}
        <Dialog open={showInfoDialog} onOpenChange={setShowInfoDialog}>
          <DialogContent className="max-w-lg dark:border-white/10">
            <div className="h-1 w-full bg-orange-500 -mt-6 mb-4" />
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Info className="h-5 w-5 text-orange-500" />
                CSV Format Guide
              </DialogTitle>
            </DialogHeader>
            <p className="mb-2 text-sm">
              Your CSV file must include the exact headers below. <em>departmentId</em>, <em>employeeId</em>, <em>hireDate</em>, and
              all employment-detail columns are optional. The first row is a guide to the allowed values and is never
              imported. You can delete it or leave it in; add your employees below it.
            </p>
            <pre className="bg-neutral-100 dark:bg-neutral-800 dark:text-neutral-200 p-4 rounded-md text-sm font-mono overflow-x-auto">{CSV_TEMPLATE}</pre>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  const blob = new Blob([CSV_TEMPLATE], { type: "text/csv;charset=utf-8;" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "employees_template.csv";
                  a.click();
                  URL.revokeObjectURL(url);
                }}
              >
                Download Sample CSV
              </Button>
              <Button onClick={() => setShowInfoDialog(false)} className="bg-orange-500 text-white">
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
    </>
  );
}
