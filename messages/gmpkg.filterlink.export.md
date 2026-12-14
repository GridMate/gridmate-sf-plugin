# summary

Export GM - Quick Filter Links

# description

Writes one JSON file per Quick Filter Link (gmpkg**xDataGrid_Preference**c of type "Quick Filter Link") to <directory>/filterlinks/<object>/<grid>/<link name>.json. Each file holds the name, object, grid name, owner, value (the auto-refresh setting) and the User Filter the link opens, by name, object, grid name and value: its Id differs in another org. A link whose User Filter no longer exists is skipped, with a warning.

Give exactly one of --query, --object and --all.

Import the files with "sf gmpkg filterlink import", after the User Filters ("sf gmpkg userfilter export" and "sf gmpkg userfilter import").

# flags.targetOrg.summary

Target org username/alias

# flags.query.summary

SOQL query on gmpkg**xDataGrid_Preference**c that selects the Quick Filter Links to export. It must return Id; records of another type are ignored.

# flags.object.summary

Export every Quick Filter Link of this object (API name).

# flags.all.summary

Export every Quick Filter Link of the org.

# flags.directory.summary

Export output directory.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" --all
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -s Opportunity
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -q "SELECT Id FROM gmpkg**xDataGrid_Preference**c WHERE gmpkg**xDataGrid_Name**c = 'Opportunity_All_Grid'"
