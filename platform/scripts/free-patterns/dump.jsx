#target illustrator
// Dump every top-level item (and, inside groups holding several sizes, their children) of each pattern to JSON.
(function(){
  app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
  var S = "C:/Users/User/AppData/Local/Temp/claude/0f000e6bd84c9f34/0f6174e1-1883-49c6-98ee-c5aa06674679/scratchpad";
  var SRC = new Folder(S + "/art/src"), OUT = new Folder(S + "/art/dump");
  if (!OUT.exists) OUT.create();
  function mm(v){ return Math.round(v/2.834645*10)/10; }
  var B = String.fromCharCode(92), Q = String.fromCharCode(34);
  function esc(s){ return String(s).split(B).join(B+B).split(Q).join(B+Q).replace(/[\r\n\t]+/g, " "); }
  function texts(it, acc){
    try{
      if (it.typename == "TextFrame"){ acc.push(it.contents); return; }
      if (it.typename == "GroupItem"){ for (var i = 0; i < it.pageItems.length; i++) texts(it.pageItems[i], acc); }
    }catch(e){}
  }
  function hasRaster(it){
    try{
      if (it.typename == "RasterItem" || it.typename == "PlacedItem") return true;
      if (it.typename == "GroupItem"){ for (var i = 0; i < it.pageItems.length; i++) if (hasRaster(it.pageItems[i])) return true; }
    }catch(e){}
    return false;
  }
  var SIZE = /^(\d{3}|X{0,3}S|M|X{0,3}L|\d+L|XXL|XL)$/i;
  function distinctSizes(acc){
    var seen = {}, n = 0;
    for (var k = 0; k < acc.length; k++){ var t = acc[k].replace(/^\s+|\s+$/g, ""); if (SIZE.test(t) && !seen[t]){ seen[t] = 1; n++; } }
    return n;
  }
  var files = SRC.getFiles("*.ai");
  for (var fi = 0; fi < files.length; fi++){
    var f = files[fi], n = decodeURI(f.name);
    if (!/^(PT_|\(|ผ่าน)/.test(n)) continue;
    var doc = null;
    try{
      doc = app.open(f);
      var o = new File(OUT.fsName + "/" + fi + ".json"); o.encoding = "UTF-8"; o.open("w");
      o.writeln('{"file":"' + esc(n) + '","items":[');
      var first = true;
      var emit = function(it, path, depth){
        var b = it.visibleBounds, acc = []; texts(it, acc);
        var big = (b[2]-b[0] > 4252 || b[1]-b[3] > 4252);   // > 1.5 m: no single piece is that large
        var split = (it.typename == "GroupItem" && (distinctSizes(acc) > 1 || big) && it.pageItems.length > 1 && !it.clipped);
        var t = []; for (var k = 0; k < acc.length; k++) t.push(Q + esc(acc[k]) + Q);
        o.writeln((first ? "" : ",") + '{"p":"' + path + '","type":"' + it.typename + '","name":"' + esc(it.name) + '","b":[' + mm(b[0]) + ',' + mm(b[1]) + ',' + mm(b[2]) + ',' + mm(b[3]) + '],"raster":' + hasRaster(it) + ',"split":' + split + ',"hidden":' + it.hidden + ',"texts":[' + t.join(",") + ']}');
        first = false;
        if (split && depth < 3){ for (var c = 0; c < it.pageItems.length; c++) emit(it.pageItems[c], path + "/" + c, depth + 1); }
      };
      var L = doc.layers[0];
      for (var i = 0; i < L.pageItems.length; i++){ var it = L.pageItems[i]; if (it.parent !== L) continue; emit(it, String(i), 0); }
      o.writeln(']}'); o.close();
      if (false){
        var U = null;
        for (i = 0; i < L.pageItems.length; i++){ var vb = L.pageItems[i].visibleBounds; if (!U) U = vb.slice(0); else { U[0]=Math.min(U[0],vb[0]); U[1]=Math.max(U[1],vb[1]); U[2]=Math.max(U[2],vb[2]); U[3]=Math.min(U[3],vb[3]); } }
        doc.artboards[0].artboardRect = [U[0]-20, U[1]+20, U[2]+20, U[3]-20];
        var ex = new ExportOptionsPNG24(); ex.artBoardClipping = true; ex.horizontalScale = 15; ex.verticalScale = 15; ex.transparency = false;
        doc.exportFile(new File(S + "/art/full/kobayashi2021.png"), ExportType.PNG24, ex);
      }
      doc.close(SaveOptions.DONOTSAVECHANGES);
    }catch(e){ var er = new File(OUT.fsName + "/err.txt"); er.encoding="UTF-8"; er.open("a"); er.writeln(n + " " + e + " line " + e.line); er.close(); try{ doc.close(SaveOptions.DONOTSAVECHANGES); }catch(_){} }
  }
})();
