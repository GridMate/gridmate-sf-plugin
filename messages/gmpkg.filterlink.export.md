# summary

Export GM - Quick Filter Links

# description

Writes one JSON file per Quick Filter Link (`gmpkg__xDataGrid_Preference__c` of type "Quick Filter Link") to <directory>/filterlinks/<object>.<grid>.<link name>.json. Each file holds the name, object, grid name, owner, value (the auto-refresh setting) and the User Filter the link opens, by name, object, grid name and value: its Id differs in another org. A link whose User Filter no longer exists is skipped, with a warning. When two links would get the same file name, " (2)" is added.

Select the links with --name, --query or both. Without either, every Quick Filter Link is exported. A link is named after its User Filter, and names are not unique: --name exports every link with that name, on any object or grid.

Import the files with "sf gmpkg filterlink import", after the User Filters ("sf gmpkg userfilter export" and "sf gmpkg userfilter import").

# flags.targetOrg.summary

Target org username/alias

# flags.name.summary

',' List of Quick Filter Link names.

# flags.query.summary

SOQL query on `gmpkg__xDataGrid_Preference__c` that selects the Quick Filter Links to export. It must return Id; records of another type are ignored.

# flags.directory.summary

Export output directory.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -n "NSW"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -q "SELECT Id FROM gmpkg__xDataGrid_Preference__c WHERE gmpkg__xDataGrid_Name__c = 'Opportunity_All_Grid'"
