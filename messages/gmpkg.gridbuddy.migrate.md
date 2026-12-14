# summary

Convert exported GridBuddy grids to GM - User Grids

# description

Converts a file written by "sf gmpkg gridbuddy export" (or every file in a directory) into GridMate import files:

- one User Grid for the parent and one for each child level, in <directory>/<object>/<developer name>.json;
- the grid's admin filters as User Filters, in <directory>/userfilters/<object>/<developer name>/<filter name>.json, each with a Quick Filter Link in <directory>/filterlinks/<object>/<developer name>/<filter name>.json: the files "sf gmpkg userfilter import" and "sf gmpkg filterlink import" read. The GridBuddy "Default filter" is one of them; the grid's own filter stays empty, because GridMate applies it underneath every User Filter. Users' personal saved filters are not migrated, because GridMate User Filters are visible to every user; the report gives their number;
- a conversion report, <directory>/<developer name>.report.md, listing dropped fields, filters that were left out, and manual steps.

Import them all with "sf gmpkg usergrid import -d <directory> --include-user-filters --include-filter-links".

The target org is used to describe objects and fields: fields that don't exist are dropped, and filters and colour rules that fail a check (unknown field, inactive picklist value, unsupported operator, more than two semi-joins) are left out. Both are listed in the report.

# flags.targetOrg.summary

Target org username/alias (used to describe objects and fields).

# flags.file.summary

GridBuddy export file to migrate, or a directory of export files.

# flags.directory.summary

Output directory for the User Grid files and reports.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -f "/data/gridbuddy/export/Account/Accounts.json" -d "/data/gridbuddy/migrated"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -f "/data/gridbuddy/export" -d "/data/gridbuddy/migrated"
