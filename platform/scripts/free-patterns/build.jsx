#target illustrator
// Build one file per size from plan.json: copy the planned pieces out of each source pattern,
// lay them out as planned, add a title + 100 mm scale square, save .ai + .pdf + a small PNG preview.
// Source files are scratch copies; they are closed without saving. Documents the user has open are left alone.
(function(){
  app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
  var S = "C:/Users/User/AppData/Local/Temp/claude/0f000e6bd84c9f34/0f6174e1-1883-49c6-98ee-c5aa06674679/scratchpad";
  var OUT = "C:/Users/User/Desktop/Axiom Free Patterns";
  var PREV = new Folder(S + "/art/previews"); if (!PREV.exists) PREV.create();
  var MM = 2.834645;
  var LOG = new File(S + "/art/build_log.txt"); LOG.encoding = "UTF-8"; LOG.open("w"); LOG.close();
  function log(s){ LOG.open("a"); LOG.writeln(s); LOG.close(); }

  var pf = new File(S + "/art/plan.json"); pf.encoding = "UTF-8"; pf.open("r"); var plan = eval("(" + pf.read() + ")"); pf.close();
  var root = new Folder(OUT); if (!root.exists) root.create();

  function resolve(doc, path){
    var parts = path.split("/"), L = doc.layers[0], it = L.pageItems[parseInt(parts[0], 10)];
    for (var k = 1; k < parts.length; k++) it = it.pageItems[parseInt(parts[k], 10)];
    return it;
  }
  function font(){
    var names = ["ArialMT", "Arial-BoldMT", "MyriadPro-Regular", "Tahoma"];
    for (var i = 0; i < names.length; i++){ try{ return app.textFonts.getByName(names[i]); }catch(e){} }
    return null;
  }
  function black(doc){ var c = new CMYKColor(); c.cyan = 0; c.magenta = 0; c.yellow = 0; c.black = 100; return c; }
  function prettySize(code, size){
    if (code == "CB-005"){
      if (size == "XL") return "XL-2L";
      if (size == "XXL") return "XXL-3L";
    }
    if (size == "SPECIAL-M") return "Special-M";
    if (size == "SPECIAL-L") return "Special-L";
    return size;
  }

  // group plan entries by source file so each source opens once
  var bySrc = {}, order = [];
  for (var i = 0; i < plan.length; i++){ var p = plan[i]; if (!bySrc[p.src]){ bySrc[p.src] = []; order.push(p.src); } bySrc[p.src].push(p); }

  for (var si = 0; si < order.length; si++){
    var srcName = order[si], src = null;
    try{ src = app.open(new File(S + "/art/src/" + srcName)); }catch(e){ log("OPEN FAIL " + srcName + " " + e); continue; }
    log("== " + srcName);
    var jobs = bySrc[srcName];
    for (var j = 0; j < jobs.length; j++){
      var job = jobs[j], nd = null;
      var sizeName = prettySize(job.code, job.size);
      var folder = new Folder(OUT + "/" + job.folder); if (!folder.exists) folder.create();
      var base = job.folder.replace(/^\d+_/, "") + "_" + sizeName;
      try{
        nd = app.documents.add(DocumentColorSpace.CMYK, 1000, 1000);
        var lay = nd.layers[0]; lay.name = "Pattern " + sizeName;
        var n = 0;
        for (var path in job.moves){
          if (!job.moves.hasOwnProperty(path)) continue;
          var it = resolve(src, path), mv = job.moves[path];
          var ob = it.visibleBounds;
          var dup = it.duplicate(lay, ElementPlacement.PLACEATEND);
          var nb = dup.visibleBounds;
          // target top-left = original top-left + planned move (mm -> pt)
          dup.translate((ob[0] + mv[0] * MM) - nb[0], (ob[1] + mv[1] * MM) - nb[1]);
          n++;
        }
        // title + scale square on their own layer
        var info = nd.layers.add(); info.name = "Info (delete before cutting)";
        var sq = info.pathItems.rectangle(0, 0, 100 * MM, 100 * MM);
        sq.filled = false; sq.stroked = true; sq.strokeWidth = 1; sq.strokeColor = black(nd);
        var cap = info.textFrames.add(); cap.contents = "100 x 100 mm";
        cap.textRange.characterAttributes.size = 24; cap.position = [8 * MM, -8 * MM];
        var t = info.textFrames.add();
        t.contents = "Axiom Siam  |  " + job.product + "  |  Size " + sizeName + "\r"
                   + "Free pattern for personal / club use. Print or plot at 100% (1:1). Check the square measures 100 x 100 mm.\r"
                   + "Lines are cut lines; dark bands are rib / trim pieces. Parts marked with a size range are shared by those sizes.";
        var f = font(); if (f) t.textRange.characterAttributes.textFont = f;
        t.textRange.characterAttributes.size = 28;
        t.paragraphs[0].characterAttributes.size = 60;
        t.position = [120 * MM, 0];
        if (f) cap.textRange.characterAttributes.textFont = f;
        cap.textRange.characterAttributes.fillColor = black(nd); t.textRange.characterAttributes.fillColor = black(nd);

        var U = null;
        for (var q = 0; q < nd.pageItems.length; q++){
          var vb = nd.pageItems[q].visibleBounds;
          if (!U) U = vb.slice(0); else { U[0]=Math.min(U[0],vb[0]); U[1]=Math.max(U[1],vb[1]); U[2]=Math.max(U[2],vb[2]); U[3]=Math.min(U[3],vb[3]); }
        }
        // centre the layout on the new document's first artboard: the canvas (~5.78 m) is centred there,
        // and a tall layout starting at y=0 runs off it
        var ab0 = nd.artboards[0].artboardRect;
        var sx = (ab0[0] + ab0[2]) / 2 - (U[0] + U[2]) / 2, sy = (ab0[1] + ab0[3]) / 2 - (U[1] + U[3]) / 2;
        for (q = 0; q < nd.pageItems.length; q++){ if (nd.pageItems[q].parent.typename == "Layer") nd.pageItems[q].translate(sx, sy); }
        U = [U[0] + sx, U[1] + sy, U[2] + sx, U[3] + sy];
        var M = 15 * MM;
        nd.artboards[0].artboardRect = [U[0]-M, U[1]+M, U[2]+M, U[3]-M];
        nd.artboards[0].name = sizeName;

        var ao = new IllustratorSaveOptions(); ao.pdfCompatible = true; ao.compressed = true; ao.embedICCProfile = false;
        nd.saveAs(new File(folder.fsName + "/" + base + ".ai"), ao);
        var po = new PDFSaveOptions(); po.preserveEditability = false; po.generateThumbnails = true; po.viewAfterSaving = false;
        po.compatibility = PDFCompatibility.ACROBAT7;
        nd.saveAs(new File(folder.fsName + "/" + base + ".pdf"), po);
        var wpt = U[2] - U[0] + 2 * M;
        var ex = new ExportOptionsPNG24(); ex.artBoardClipping = true; ex.transparency = false;
        ex.horizontalScale = ex.verticalScale = Math.min(100, 90000 / wpt);
        nd.exportFile(new File(PREV.fsName + "/" + base + ".png"), ExportType.PNG24, ex);
        log(base + ": " + n + " parts  " + Math.round((U[2]-U[0])/MM) + " x " + Math.round((U[1]-U[3])/MM) + " mm");
        nd.close(SaveOptions.DONOTSAVECHANGES);
      }catch(e){ log("ERR " + base + " " + e + " line " + e.line); try{ nd.close(SaveOptions.DONOTSAVECHANGES); }catch(_){} }
    }
    src.close(SaveOptions.DONOTSAVECHANGES);
  }
  log("END");
})();
