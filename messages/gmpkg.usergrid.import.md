# summary

Import GM - User Grid

# description

You can import either a file or a directory. Files under userfilters/ and filterlinks/ sub-directories are not read as grids.

With --include-user-filters and --include-filter-links, the User Filters and Quick Filter Links of the directory are imported after the grids, as "sf gmpkg userfilter import" and "sf gmpkg filterlink import" do.

# flags.targetOrg.summary

Target org username/alias

# flags.file.summary

file path to import

# flags.directory.summary

directory path to import.

# flags.owner.summary

default grid owner

# flags.includeUserFilters.summary

After the grids, import the User Filters in <directory>/userfilters (as "sf gmpkg userfilter import" does). The --owner flag applies to them too.

# flags.includeFilterLinks.summary

After the grids and User Filters, import the Quick Filter Links in <directory>/filterlinks (as "sf gmpkg filterlink import" does). The --owner flag applies to them too.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/Opportunity/import"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -f "/data/Opportunity/import" -u username
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -f "/data/Opportunity/import/Opportunity_All_Grid.json"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/gridbuddy/migrated" --include-user-filters --include-filter-links
