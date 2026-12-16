# summary

Export GM - User Filters

# description

Writes one JSON file per User Filter (`gmpkg__xDataGrid_Preference__c` of type "User Filter") to <directory>/userfilters/<object>.<grid>.<filter name>.json, or <object>.<filter name>.json for a global User Filter (no grid name: GridMate shows it on every grid of its object). Each file holds the name, object, grid name, description, owner and value (the filter criteria). The file name is only for people: the import reads everything from the file. When two User Filters would get the same file name, " (2)" is added.

Select the User Filters with --name, --query or both. Without either, every User Filter is exported. Names are not unique: --name exports every User Filter with that name, on any object or grid.

Import the files with "sf gmpkg userfilter import". Export the Quick Filter Links that point to them with "sf gmpkg filterlink export".

# flags.targetOrg.summary

Target org username/alias

# flags.name.summary

',' List of User Filter names.

# flags.query.summary

SOQL query on `gmpkg__xDataGrid_Preference__c` that selects the User Filters to export. It must return Id; records of another type are ignored.

# flags.directory.summary

Export output directory.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -n "NSW,Open: mine"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -q "SELECT Id FROM gmpkg__xDataGrid_Preference__c WHERE gmpkg__xObject_Name__c = 'Opportunity'"
