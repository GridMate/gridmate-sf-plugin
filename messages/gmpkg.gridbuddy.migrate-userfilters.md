# summary

Convert the admin filters of exported GridBuddy grids to GM - User Filters

# description

Reads the files written by "sf gmpkg gridbuddy export" (--file: one file, or a directory, as for "sf gmpkg gridbuddy migrate"), converts each grid as "sf gmpkg gridbuddy migrate" does, and writes:

- the grid's admin filters as User Filters, in <directory>/userfilters/<object>.<developer name>.<filter name>.json: the files "sf gmpkg userfilter import" reads. The GridBuddy "Default filter" is one of them. Each User Filter goes to the grid of the level its criteria are on, under the developer name "sf gmpkg gridbuddy migrate" gives that grid. Users' personal saved filters are not migrated, because GridMate User Filters are visible to every user; the report gives their number;
- a report, <directory>/reports/<developer name>.userfilters.report.md, listing the filters that were left out (unknown field, inactive picklist value, unsupported operator, more than two semi-joins) and those to check.

Use the same export files, target org and directory as "sf gmpkg gridbuddy migrate", so the User Filters land on the grids it wrote. Import them with "sf gmpkg userfilter import" after the grids.

# flags.targetOrg.summary

Target org username/alias (used to describe objects and fields).

# flags.file.summary

GridBuddy export file to migrate, or a directory of export files.

# flags.directory.summary

Output directory for the User Filter files and reports.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -f "/data/gridbuddy/export/gridbuddy/Accounts.json" -d "/data/gridbuddy/migrated"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -f "/data/gridbuddy/export" -d "/data/gridbuddy/migrated"
