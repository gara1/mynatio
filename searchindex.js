// search index for WYSIWYG Web Builder
var database_length = 0;

function SearchPage(url, title, keywords, description)
{
   this.url = url;
   this.title = title;
   this.keywords = keywords;
   this.description = description;
   return this;
}

function SearchDatabase()
{
   database_length = 0;
   this[database_length++] = new SearchPage("index.html", "index", "index menu nbsp crea user heatmap ", "");
   this[database_length++] = new SearchPage("user.html", "user", "user menu nbsp crea heatmap ", "");
   this[database_length++] = new SearchPage("heatmap.html", "heatmap", "heatmap menu nbsp crea user ", "");
   return this;
}
