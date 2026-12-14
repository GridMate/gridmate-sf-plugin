# summary

Export GM - User Filters

# description

Writes one JSON file per User Filter (gmpkg**xDataGrid_Preference**c of type "User Filter") to <directory>/userfilters/<object>/<grid>/<filter name>.json. Global User Filters (no grid name: GridMate shows them on every grid of their object) go directly in <directory>/userfilters/<object>. Each file holds the name, object, grid name, description, owner and value (the filter criteria).

Give exactly one of --query, --object and --all.

Import the files with "sf gmpkg userfilter import". Export the Quick Filter Links that point to them with "sf gmpkg filterlink export".

# flags.targetOrg.summary

Target org username/alias

# flags.query.summary

SOQL query on gmpkg**xDataGrid_Preference**c that selects the User Filters to export. It must return Id; records of another type are ignored.

# flags.object.summary

Export every User Filter of this object (API name), global ones included.

# flags.all.summary

Export every User Filter of the org.

# flags.directory.summary

Export output directory.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" --all
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -s Opportunity
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -q "SELECT Id FROM gmpkg**xDataGrid_Preference**c WHERE gmpkg**xDataGrid_Name**c = 'Opportunity_All_Grid'"
