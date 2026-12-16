# summary

Convert exported GridBuddy grids to GM - User Grids

# description

Converts the files written by "sf gmpkg gridbuddy export" into "sf gmpkg usergrid import" files. --file is one export file, or a directory: its gridbuddy/ folder when it has one, otherwise its files. It writes:

- one User Grid for the parent and one for each child level, in <directory>/usergrids/<developer name>.json. Grids that get admin filters have end-user filtering enabled; their own filter stays empty, because the GridBuddy "Default filter" becomes a User Filter and GridMate would apply the grid's filter underneath every User Filter;
- a conversion report, <directory>/reports/<developer name>.report.md, listing dropped fields, items that were left out, and manual steps.

The admin filters are migrated by "sf gmpkg gridbuddy migrate-userfilters".

The target org is used to describe objects and fields: fields that don't exist are dropped, and colour rules that fail a check (unknown field, inactive picklist value, unsupported operator) are left out. Both are listed in the report.

Import the grids with "sf gmpkg usergrid import -d <directory>".

# flags.targetOrg.summary

Target org username/alias (used to describe objects and fields).

# flags.file.summary

GridBuddy export file to migrate, or a directory of export files.

# flags.directory.summary

Output directory for the User Grid files and reports.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -f "/data/gridbuddy/export/gridbuddy/Accounts.json" -d "/data/gridbuddy/migrated"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -f "/data/gridbuddy/export" -d "/data/gridbuddy/migrated"
